// Vercel Serverless Function entrypoint for all /api/* routes (via vercel.json rewrite).
import { handleApiRequest } from '../lib/authCore.mjs';

export default async function handler(req, res) {
  try {
    return await handleApiRequest(req, res);
  } catch (err) {
    console.error('API Error:', err);
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Lỗi máy chủ: ' + (err?.message || 'Unknown error') }));
  }
}
