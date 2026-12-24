# Salon inventory changes

Frontend: My Products contains Download Template, Upload Excel with preview and validation, and owner-only Delete All Inventory. The inventory edit form lets owners replace available quantity; managers retain price/MRP/GST editing.

Template: Name, Qty, MRP, Brand, Type, Size. Name, Qty, Brand and Type are required. MRP may be blank or omitted; selling prices are not edited by uploads. Size is required for Professional and optional for Retail. Retail Qty is units; Professional Qty is packs, and Qty × Size is the added available volume. Size is the amount in one pack/bottle, in the existing product/catalogue unit, defaulting to ml for new Professional products. A supplied size must match an existing configured pack size. Up to 500 rows, one worksheet, .xlsx/.xls, maximum 5 MB. Uploads are additive, including repeated uploads. Conflicting duplicate MRPs/sizes are rejected. Old spreadsheets containing Price should be replaced with the new template.

Backend files are prepared in `backend/` for `D:/Work/saloncartappbackend`. `install.ps1` verifies every original and staged file hash, backs up changed backend files locally, and installs only the reviewed files in `manifest.json`. Installation needs filesystem approval because the backend is outside the writable workspace. It does not access a database, run a server, or deploy anything.

Tests:

```powershell
$env:CI='true'
node node_modules/react-scripts/bin/react-scripts.js test --watchAll=false --runInBand --silent
$env:INVENTORY_BACKEND_ROOT='D:/Work/saloncartappbackend'
node --test .inventory-work/backend/tests/salonInventoryBulk.test.cjs .inventory-work/backend/tests/salonInventoryPermissions.test.cjs .inventory-work/backend/tests/salonInventoryListing.test.cjs
```

Backend tests use controlled model fixtures, the real authorization middleware, and the real Mongoose salon schema. They do not connect to a database. Existing frontend Monsoon Coins tests are included. Production build output is in `artifacts/inventory-build`.

Bulk import matches normalized Name + Brand + Type against All Products. Duplicate catalogue matches use the first entry in ascending catalogue _id order. MRP and Size do not choose the duplicate id; Size is still validated against the selected pack size. Matches keep the catalogue itemId and catalogueId, use canonical name/brand, and update existing salon rows by that mapped itemId. Blank MRP preserves existing/catalogue MRP. Unmatched products retain their Retail/Professional type and are grouped under Others with their own allocated item ids. My Products has an Inventory group filter and GROUP column; the listing classifies legacy rows by actual catalogue itemId lookup before filtering/counting/pagination. The catalogue and purchase orders are not modified. Snapshot comparison with retries avoids overwriting concurrent stock changes.

Bulk wipe requires both database-backed owner authorization and the exact `DELETE` confirmation. It clears only the authenticated salon's product array. Historical orders/bills remain. Existing inventory reports reconstruct historical balances from current stock and recorded transactions; manual imports/corrections retain the same existing historical-report limitations as manual additions.

Quantity updates use a stock snapshot condition and return 409 if stock changed before saving. Retail quantity must be a non-negative integer; Professional quantity may be a partial pack. Both stockQuantity and available totalSize are updated together for Professional products.
