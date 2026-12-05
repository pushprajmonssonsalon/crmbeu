const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = 'D:/Work/saloncartappbackend';
const staged = path.join(__dirname, 'backend');
const hashes = {};
function read(relative) {
  const bytes = fs.readFileSync(path.join(root, relative));
  hashes[relative] = crypto.createHash('sha256').update(bytes).digest('hex');
  return bytes.toString('utf8').replace(/\r\n/g, '\n');
}
function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Expected one exact match: ' + before.slice(0, 110));
  return source.replace(before, after);
}
let controller = read('controllers/appointment.js');
controller = 'const professionalConsumption = require("./appointmentConsumption");\n' + controller;
controller = replaceOnce(controller,
  'exports.bookAppointmentFromCrm = async (req, res) => {',
  'exports.bookAppointmentFromCrm = async (req, res) => {\n  if (Array.isArray(req.body.services) && req.body.services.some((service) => service.productConsumption?.length)) {\n    return professionalConsumption.book(req, res);\n  }');
const editStart = controller.indexOf('exports.editAppointmentBookedFromCrm =');
const editEnd = controller.indexOf('exports.deleteAppointment =', editStart);
let edit = controller.slice(editStart, editEnd);
edit = replaceOnce(edit, 'const appointment = await AppointmentModel.findOne({ _id: id });',
  'const appointment = await AppointmentModel.findOne({ _id: id, salonId: req.salon.salonId });');
edit = replaceOnce(edit, '    let customer = appointment.customer;',
  '    if (appointment.status !== 1) return res.status(409).send({ message: "Only pending appointments can be edited", success: false });\n    let customer = appointment.customer;');
edit = replaceOnce(edit, `    let data = await AppointmentModel.findOneAndUpdate(
      { _id: id },
      { $set: obj },
    );`, `    let data = appointment.consumptionStockManaged
      ? await professionalConsumption.saveEdited(id, req.salon.salonId, obj, services)
      : await AppointmentModel.findOneAndUpdate({ _id: id, salonId: req.salon.salonId }, { $set: obj });`);
edit = replaceOnce(edit, '    console.log(err);\n    res.status(401)',
  '    if (err.status || err.code === 20) return professionalConsumption.sendError(res, err);\n    console.log(err);\n    res.status(401)');
controller = controller.slice(0, editStart) + edit + controller.slice(editEnd);
const statusStart = controller.indexOf('exports.changeAppointmentStatus =');
const statusEnd = controller.indexOf('\nexports.', statusStart + 10);
let status = controller.slice(statusStart, statusEnd);
status = replaceOnce(status, 'let appointment = await AppointmentModel.findOne({ _id: id });',
  'let appointment = await AppointmentModel.findOne({ _id: id, salonId });');
status = replaceOnce(status, '    if (status == 2 && appointment.status == 1) {',
  '    if (status == 2 && appointment.status == 1 && appointment.consumptionStockManaged) {\n      return professionalConsumption.cancelPending(req, res);\n    }\n    if (status == 2 && appointment.status == 1) {');
controller = controller.slice(0, statusStart) + status + controller.slice(statusEnd);
controller = replaceOnce(controller, '  let { appointmentId, productUsed } = req.body;\n  try {',
  '  let { appointmentId, productUsed } = req.body;\n  try {\n    const appointment = await AppointmentModel.findOne({ _id: appointmentId, salonId });\n    if (!appointment) return res.status(404).send({ message: "Appointment not found" });\n    if (appointment.consumptionStockManaged) return res.status(409).send({ message: "Consumption is managed by the appointment services; the old quantity editor is disabled" });');
let schema = read('models/appointment.js');
schema = replaceOnce(schema, '    productUsed: {',
  '    // Professional usage was deducted atomically when this CRM booking was created.\n    consumptionStockManaged: { type: Boolean, default: false },\n    productUsed: {');
for (const [relative, text] of [['controllers/appointment.js', controller], ['models/appointment.js', schema]]) {
  const target = path.join(staged, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}
for (const relative of ['controllers/appointmentConsumption.js', 'utils/professionalConsumption.js']) {
  const target = path.join(root, relative);
  hashes[relative] = fs.existsSync(target) ? crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex') : null;
}
fs.writeFileSync(path.join(__dirname, 'backend-original-hashes.json'), JSON.stringify(hashes, null, 2));
console.log('Prepared four backend files for approval; backend has not been changed.');
