const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = 'D:/Work/saloncartappbackend';
const output = path.join(__dirname, 'edit-backend');
const hashes = {};
const read = (relative) => {
  const bytes = fs.readFileSync(path.join(root, relative));
  hashes[relative] = crypto.createHash('sha256').update(bytes).digest('hex');
  return bytes.toString('utf8').replace(/\r\n/g, '\n');
};
const replace = (text, before, after) => {
  if (text.split(before).length !== 2) throw new Error('Expected one exact match: ' + before);
  return text.replace(before, after);
};
let helper = read('controllers/appointmentConsumption.js');
helper = replace(helper, '{ fail, prepareServices, stockUpdate }', '{ fail, prepareServices, stockUpdate, aggregateUsage, round }');
helper = replace(helper,
  '  const appointment = await Appointment.findOne({ _id: id, salonId, status: 1, consumptionStockManaged: true }).session(session);',
  '  const appointment = await Appointment.findOne({ _id: id, salonId, status: 1 }).session(session);');
helper = replace(helper,
  '  await adjustStock(salonId, appointment.productUsed, usage.productUsed, session);',
  `  // Preserve older usage for which no service was recorded. Only the change
  // in the service allocations affects stock, including when first enabling
  // consumption on a booking that originally had none.
  const previousAllocation = new Map(aggregateUsage((appointment.services || []).flatMap((s) => s.productConsumption || [])).map((row) => [row.itemId, row.sizeUsed]));
  const unassigned = aggregateUsage(appointment.productUsed || []).map((row) => ({
    ...row, sizeUsed: round(Math.max(0, row.sizeUsed - (previousAllocation.get(row.itemId) || 0))),
  })).filter((row) => row.sizeUsed > 0);
  const productUsed = aggregateUsage([...unassigned, ...usage.productUsed]);
  await adjustStock(salonId, appointment.productUsed, productUsed, session);`);
helper = replace(helper,
  '    $set: { ...fields, services: usage.services, productUsed: usage.productUsed },',
  '    $set: { ...fields, services: usage.services, productUsed, consumptionStockManaged: true },');
let controller = read('controllers/appointment.js');
controller = replace(controller,
  '    let data = appointment.consumptionStockManaged\n      ? await professionalConsumption.saveEdited',
  '    const managesConsumption = appointment.consumptionStockManaged || (Array.isArray(services) && services.some((service) => service.productConsumption?.length));\n    let data = managesConsumption\n      ? await professionalConsumption.saveEdited');
for (const [relative, text] of [['controllers/appointment.js', controller], ['controllers/appointmentConsumption.js', helper]]) {
  fs.mkdirSync(path.dirname(path.join(output, relative)), { recursive: true });
  fs.writeFileSync(path.join(output, relative), text);
}
fs.mkdirSync(path.join(output, 'utils'), { recursive: true });
fs.copyFileSync(path.join(root, 'utils/professionalConsumption.js'), path.join(output, 'utils/professionalConsumption.js'));
fs.writeFileSync(path.join(__dirname, 'edit-backend-original-hashes.json'), JSON.stringify(hashes, null, 2));
console.log('Prepared two backend controller changes for review; backend is unchanged.');
