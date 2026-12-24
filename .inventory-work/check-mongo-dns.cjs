const { Resolver } = require("node:dns").promises;
const name = "_mongodb._tcp.cluster0.6rybiyp.mongodb.net";
async function check(label, servers) {
  const resolver = new Resolver({ timeout: 2500, tries: 1 });
  if (servers) resolver.setServers(servers);
  try {
    const records = await resolver.resolveSrv(name);
    console.log(JSON.stringify({ resolver: label, ok: true, records: records.length }));
  } catch (error) { console.log(JSON.stringify({ resolver: label, ok: false, code: error.code })); }
}
Promise.all([check("System DNS"), check("Cloudflare DNS", ["1.1.1.1"]), check("Google DNS", ["8.8.8.8"])]).catch(() => { process.exitCode = 1; });
