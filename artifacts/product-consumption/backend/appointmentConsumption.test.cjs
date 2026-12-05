const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const backendRoot = process.env.CONSUMPTION_BACKEND_ROOT || __dirname;
const utils = require(path.join(backendRoot, 'utils/professionalConsumption'));
const clone = (value) => JSON.parse(JSON.stringify(value));

function fixture({ failCreate = false } = {}) {
  let state = {
    salon: { _id: 'salon', products: [
      { itemId: 1, type: 'Professional', name: 'Colour', totalSize: 100, unit: 'ml', stockQuantity: 1 },
      { itemId: 2, type: 'Retail', name: 'Shampoo', stockQuantity: 10 },
    ] },
    user: { _id: 'user', phoneNumber: '9999999999', activeMembership: [{ _id: 'membership', creditsLeft: 100 }] },
    appointments: [],
  };
  let session;
  const query = (get) => ({ session: async (s) => { assert.equal(s, session); return clone(get()); } });
  const findAppointment = (filter) => state.appointments.find((a) => Object.entries(filter).every(([key,value]) => a[key] === value));
  const models = {
    Salon: {
      findById: (id) => query(() => id === state.salon._id ? state.salon : null),
      updateOne: async (filter, update, options) => {
        assert.equal(options.session, session);
        const canUpdate = filter._id === state.salon._id && filter.$and.every((condition) => {
          const match = condition.products.$elemMatch;
          return state.salon.products.some((p) => p.itemId === match.itemId && p.type === match.type && (!match.totalSize || p.totalSize >= match.totalSize.$gte));
        });
        if (!canUpdate) return { matchedCount: 0 };
        for (const [key, delta] of Object.entries(update.$inc)) {
          const tag = key.match(/\$\[(.*?)\]/)[1];
          const arrayFilter = options.arrayFilters.find((f) => f[`${tag}.itemId`] !== undefined);
          state.salon.products.find((p) => p.itemId === arrayFilter[`${tag}.itemId`]).totalSize += delta;
        }
        return { matchedCount: 1 };
      },
    },
    User: {
      findOne: (filter) => query(() => filter.phoneNumber === state.user.phoneNumber ? state.user : null),
      findOneAndUpdate: async (filter, update, options) => { assert.equal(options.session, session); Object.assign(state.user, update.$set); return clone(state.user); },
      updateOne: async (filter, update, options) => {
        assert.equal(options.session, session);
        const membership = state.user.activeMembership[0];
        if (filter.activeMembership && membership.creditsLeft < filter.activeMembership.$elemMatch.creditsLeft.$gte) return { matchedCount: 0 };
        if (update.$inc['activeMembership.$.creditsLeft']) membership.creditsLeft += update.$inc['activeMembership.$.creditsLeft'];
        return { matchedCount: 1 };
      },
    },
    Appointment: {
      create: async (docs, options) => {
        assert.equal(options.session, session);
        if (failCreate) throw new Error('Simulated database insert failure');
        state.appointments.push(...clone(docs).map((doc) => ({ ...doc, _id: 'appointment' })));
      },
      findOne: (filter) => query(() => findAppointment(filter) || null),
      findOneAndUpdate: async (filter, update, options) => { assert.equal(options.session, session); const a = findAppointment(filter); if (!a) return null; Object.assign(a, clone(update.$set)); return clone(a); },
      updateOne: async (filter, update, options) => { assert.equal(options.session, session); const a = findAppointment(filter); if (!a) return { matchedCount: 0 }; Object.assign(a, clone(update.$set)); return { matchedCount: 1 }; },
    },
  };
  const mongoose = { startSession: async () => {
    session = {
      withTransaction: async (work) => {
        const snapshot = clone(state);
        try { return await work(); } catch (error) { state = snapshot; throw error; }
      },
      endSession: async () => {},
    };
    return session;
  } };
  const module = { exports: {} };
  const dependencies = { mongoose, '../models/appointment': models.Appointment, '../models/parlor': models.Salon, '../models/user': models.User,
    '../services/feedbackService': { buildFeedbackFieldsForCreate: () => ({ feedbackStatus: 'pending' }) }, '../utils/professionalConsumption': utils };
  vm.runInNewContext(fs.readFileSync(path.join(backendRoot, 'controllers/appointmentConsumption.js'), 'utf8'), {
    module, exports: module.exports, require: (name) => { if (!(name in dependencies)) throw new Error(name); return dependencies[name]; },
    console: { error: () => {} },
  });
  const service = (sizeUsed) => ({ name: 'Hair colour', price: 500, productConsumption: [{ itemId: 1, sizeUsed, unit: 'ml' }] });
  const request = { salon: { salonId: 'salon' }, body: { customer: { phoneNumber: state.user.phoneNumber }, services: [service(15), service(30)], products: [], appointmentDate: '2026-12-06T12:00:00.000Z', total: 1000, membershipUsed: true, membershipId: 'membership', membershipCreditUsed: 10, isMembershipApplied: true } };
  const response = () => ({ status(code) { this.code = code; return this; }, send(body) { this.body = body; return this; } });
  return { controller: module.exports, request, response, state: () => state, service };
}

test('booking deducts professional volume once, retains per-service usage and leaves retail stock and bill total alone', async () => {
  const f = fixture(); const res = f.response();
  await f.controller.book(f.request, res);
  assert.equal(res.code, 201);
  assert.equal(f.state().salon.products[0].totalSize, 55);
  assert.equal(f.state().salon.products[0].stockQuantity, 1);
  assert.equal(f.state().salon.products[1].stockQuantity, 10);
  assert.equal(f.state().appointments[0].productUsed[0].sizeUsed, 45);
  assert.equal(f.state().appointments[0].services[1].productConsumption[0].sizeUsed, 30);
  assert.equal(f.state().appointments[0].total, 1000);
  assert.equal(f.state().user.activeMembership[0].creditsLeft, 90);
});

test('booking insert failure rolls back stock and membership credit changes', async () => {
  const f = fixture({ failCreate: true }); const res = f.response();
  await f.controller.book(f.request, res);
  assert.equal(res.code, 500);
  assert.equal(f.state().salon.products[0].totalSize, 100);
  assert.equal(f.state().user.activeMembership[0].creditsLeft, 100);
  assert.equal(f.state().appointments.length, 0);
});

test('insufficient aggregate stock rejects the whole booking without partial deductions', async () => {
  const f = fixture(); const res = f.response();
  f.request.body.services = [f.service(60), f.service(60)];
  await f.controller.book(f.request, res);
  assert.equal(res.code, 409);
  assert.equal(f.state().salon.products[0].totalSize, 100);
  assert.equal(f.state().user.activeMembership[0].creditsLeft, 100);
  assert.equal(f.state().appointments.length, 0);
});

test('retail consumption and products not belonging to the salon are rejected', async () => {
  for (const id of [2, 999]) {
    const f = fixture(); const res = f.response();
    f.request.body.services[0].productConsumption[0].itemId = id;
    await f.controller.book(f.request, res);
    assert.equal(res.code, 400);
    assert.equal(f.state().salon.products[0].totalSize, 100);
    assert.equal(f.state().appointments.length, 0);
  }
});

test('re-saving services does not deduct twice; removing a service returns its allocation', async () => {
  const f = fixture();
  await f.controller.book(f.request, f.response());
  await f.controller.saveEdited('appointment', 'salon', {}, f.request.body.services);
  assert.equal(f.state().salon.products[0].totalSize, 55);
  await f.controller.saveEdited('appointment', 'salon', {}, [f.service(30)]);
  assert.equal(f.state().salon.products[0].totalSize, 70);
  assert.equal(f.state().appointments[0].productUsed[0].sizeUsed, 30);
  await f.controller.saveEdited('appointment', 'salon', {}, []);
  assert.equal(f.state().salon.products[0].totalSize, 100);
  assert.equal(f.state().appointments[0].productUsed.length, 0);
});

test('cancelling restores stock and credits exactly once', async () => {
  const f = fixture();
  await f.controller.book(f.request, f.response());
  f.request.body = { id: 'appointment' };
  const res = f.response();
  await f.controller.cancelPending(f.request, res);
  assert.equal(res.code, 201);
  assert.equal(f.state().salon.products[0].totalSize, 100);
  assert.equal(f.state().user.activeMembership[0].creditsLeft, 100);
  assert.equal(f.state().appointments[0].status, 2);
  assert.equal(f.state().appointments[0].feedbackStatus, 'cancelled');
  const second = f.response();
  await f.controller.cancelPending(f.request, second);
  assert.equal(second.code, 409);
  assert.equal(f.state().salon.products[0].totalSize, 100);
  assert.equal(f.state().user.activeMembership[0].creditsLeft, 100);
});

test('a different salon cannot edit the consumption allocation', async () => {
  const f = fixture();
  await f.controller.book(f.request, f.response());
  await assert.rejects(f.controller.saveEdited('appointment', 'another-salon', {}, []), /pending appointment has changed/);
  assert.equal(f.state().salon.products[0].totalSize, 55);
});

test('adding a later service deducts only its additional consumption', async () => {
  const f = fixture();
  await f.controller.book(f.request, f.response());
  await f.controller.saveEdited('appointment', 'salon', {}, [...f.request.body.services, f.service(30)]);
  assert.equal(f.state().salon.products[0].totalSize, 25);
  assert.equal(f.state().appointments[0].services.length, 3);
  assert.equal(f.state().appointments[0].productUsed[0].sizeUsed, 75);
});

test('a pending appointment created without consumption can start consuming during editing', async () => {
  const f = fixture();
  f.state().appointments.push({ _id: 'appointment', salonId: 'salon', status: 1, consumptionStockManaged: false, services: [{ name: 'Existing treatment' }], productUsed: [] });
  await f.controller.saveEdited('appointment', 'salon', {}, [f.service(30)]);
  assert.equal(f.state().salon.products[0].totalSize, 70);
  assert.equal(f.state().appointments[0].consumptionStockManaged, true);
  await f.controller.saveEdited('appointment', 'salon', {}, [f.service(30)]);
  assert.equal(f.state().salon.products[0].totalSize, 70);
});

test('old unassigned usage is retained while new service usage changes', async () => {
  const f = fixture();
  f.state().salon.products[0].totalSize = 85;
  f.state().appointments.push({ _id: 'appointment', salonId: 'salon', status: 1, consumptionStockManaged: false, services: [{ name: 'Earlier treatment' }], productUsed: [{ itemId: 1, name: 'Colour', unit: 'ml', sizeUsed: 15 }] });
  await f.controller.saveEdited('appointment', 'salon', {}, [f.service(30)]);
  assert.equal(f.state().salon.products[0].totalSize, 55);
  assert.equal(f.state().appointments[0].productUsed[0].sizeUsed, 45);
  await f.controller.saveEdited('appointment', 'salon', {}, [f.service(30)]);
  assert.equal(f.state().salon.products[0].totalSize, 55);
  await f.controller.saveEdited('appointment', 'salon', {}, []);
  assert.equal(f.state().salon.products[0].totalSize, 85);
  assert.equal(f.state().appointments[0].productUsed[0].sizeUsed, 15);
});

test('saving an unchanged fully allocated product works with zero free inventory', async () => {
  const f = fixture();
  f.request.body.services = [f.service(100)];
  await f.controller.book(f.request, f.response());
  assert.equal(f.state().salon.products[0].totalSize, 0);
  await f.controller.saveEdited('appointment', 'salon', {}, [f.service(100)]);
  assert.equal(f.state().salon.products[0].totalSize, 0);
  await assert.rejects(f.controller.saveEdited('appointment', 'salon', {}, [f.service(100), f.service(15)]), /insufficient/);
  assert.equal(f.state().salon.products[0].totalSize, 0);
  assert.equal(f.state().appointments[0].services.length, 1);
});
