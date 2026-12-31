import express from 'express';
import {resolve} from 'node:path';
import app from './app.js';
if (process.argv.includes('--production')) {
  // Only compiled static frontend assets are exposed.
  app.use(express.static(resolve('dist')));
}
const port=Number(process.env.PORT || 3001);
app.listen(port,()=>console.log('Kan API listening at http://localhost:'+port));
