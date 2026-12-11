// Vercel function for every /api/* request. Imports the compiled Nest app
// because Vercel's TS bundling does not emit the decorator metadata Nest DI needs.
export { default } from '../services/energy-prices/dist/serverless.js';
