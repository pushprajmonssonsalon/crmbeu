const base = process.argv[2] || "http://localhost:4004";
if (!["http://localhost:4004", "https://crm.smartsalon.in"].includes(base)) throw Error("Unexpected server");
async function main() {
  const response = await fetch(`${base}/inventory/getAllProducts?page=1&limit=1000`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Purete Marine Ritual", type: "Professional" }), signal: AbortSignal.timeout(20000) });
  const body = await response.json();
  if (!Array.isArray(body.data?.products)) throw Error(`${response.status}: ${body.message}`);
  console.log(JSON.stringify({ total: body.data.total, matches: body.data.products.map(product => ({ id: product._id, itemId: product.itemId, name: product.name, brand: product.brand, type: product.type, size: product.size, unit: product.unit, mrp: product.mrp })) }, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
