require('dotenv').config();
const { start } = require('./src/bot');

start().catch((err) => {
  console.error('Fatal bot error:', err);
  process.exit(1);
});
