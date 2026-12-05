# Professional product consumption

Frontend: `src/components/ServiceConsumption`, `src/utils/productConsumption`, and the CRM booking page. Each service holds its own `productConsumption` list (`itemId`, `sizeUsed`, `unit`, `name`). Shared product usage is validated across all services. Only Professional salon inventory can be consumed; it does not enter the billed retail-products list or alter the bill total.

The current routed screens are `NewBookAppointment.js` and `EditAppointmentSalon/EditAppointment.js`. Their shared `bookingParts.js` cart renders consumption underneath each service row through `renderServiceDetails`. The old screens remain intact for rollback. A booking cart service with quantity N is expanded into N stored service rows, each carrying the per-unit consumption; availability validation uses those expanded rows. The UI displays the combined usage when quantity exceeds one. The active edit screen loads saved consumption and reuses that booking's already allocated stock when validating an edit.

The new screen integration preserves the cashback flag, membership request key, membership expiry checks, staff split fields, and existing pricing/discount calculations. It filters Professional products out of the retail picker. Saved gender values such as `male`/`female` are normalized in the current screens, and saved staff names accept the older `satffName` field.

The previous Edit Quantity Used entry point and popup mount have been removed. Appointment details show Professional Product Consumption grouped under each service name. Older usage without a service association remains visible separately.

Pending appointment editing has the same searchable product and quantity controls, including for newly added services. Validation includes the booking's already deducted allocation so that re-saving unchanged usage works even when free stock is zero. The explanatory line below the product selector has been removed.

## Approved backend patch

The reviewed backend files are in `backend/`. They were applied to `D:/Work/saloncartappbackend` after approval. Original controller/schema files were backed up in `backend-backup-1796450602325/` in this folder.

- `controllers/appointmentConsumption.js`: transactional creation, professional-stock adjustment, delta updates on pending edits, and cancellation restoration.
- `utils/professionalConsumption.js`: validation, unit handling, aggregation, and an atomic all-products conditional update using `totalSize`.
- `controllers/appointment.js`: connect the above to booking/edit/cancel routes and prevent use of the old quantity endpoint for newly managed bookings.
- `models/appointment.js`: mark appointments whose professional consumption is managed at booking.

Existing bookings with no consumption continue through the existing creation flow. Professional consumption reduces available `totalSize` in the product's inventory unit. It does not decrement bottle/package `stockQuantity` for a partial usage. Bill completion has no second professional-stock deduction.

The database must support MongoDB transactions (replica set or sharded deployment). No automatic fallback to non-atomic stock writes is used. No live database transactions or live bookings have been run during development.

`apply-backend.cjs` applied the four reviewed files after approval, verified the originals against recorded hashes, and backed them up before writing. The server was not restarted or deployed.

The subsequent editing patch was also applied after approval. It enables consumption on appointments that originally had none, preserves older unassigned usage, and retains MongoDB subdocument names and units. Backups for that patch are in `edit-backend-backup-1796452465520/` and `edit-backend-backup-1796452564296/`.

## Checks

- `npm test -- --watchAll=false --runInBand`: 27 frontend unit/UI tests, including both currently routed screens, multi-unit consumption, pending editing, saved gender, and grouped display.
- With `CONSUMPTION_BACKEND_ROOT=D:/Work/saloncartappbackend`, `node --test artifacts/product-consumption/backend/appointmentConsumption.test.cjs artifacts/product-consumption/backend/professionalConsumption.test.cjs`: 18 backend logic/controller tests against the installed source using in-memory model/session doubles, with no database writes.
- `npm run build`: production compile succeeds with existing lint/toolchain warnings.

Backend tests cover stock aggregation, product type and unit checks, decimal quantities, same-data re-save, service removal, create rollback, insufficient stock, cancellation, and salon scoping. They do not substitute for testing against a transaction-capable MongoDB deployment.

`node artifacts/product-consumption/check-new-ui.cjs` checks the currently running frontend in an isolated headless browser with every API request intercepted and served demo data. It checks booking and editing at 1440 px and 390 px, saved/editable usage, delete-action placement, runtime errors and horizontal overflow. Screenshots are stored beside that script. No live backend requests or bookings are made.
