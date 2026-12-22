// Recovery demo, step 1 of 2.  Writes 500 documents with { j: true } (journal flushed), then you kill mongod with kill -9.
// Step 2: restart "npm run db:start", then run "node scripts/crash-demo.js check".  All 500 documents must still be there.
import { connect, client } from '../src/db.js';
const { ledger } = await connect();
if (process.argv[2] === 'check') {
  const n = await ledger.countDocuments({ crash_demo: true });
  console.log(`After the crash and restart: ${n} of 500 demo documents survived.`); await ledger.deleteMany({ crash_demo: true });
} else {
  await ledger.deleteMany({ crash_demo: true });
  const docs = Array.from({ length: 500 }, (_, i) => ({ _id: 1000 + i, label: 'crash-demo', balance: 1, crash_demo: true }));
  await ledger.insertMany(docs, { writeConcern: { w: 1, j: true } });
  console.log('500 documents committed with j:true (journal on disk). Now run:  kill -9 $(pgrep -x mongod)');
}
await client.close();
