// Vercel Serverless Function catch-all for /api/auth/* and /api/admin/*
import { handleApiRequest } from '../lib/authCore.mjs';

export default async function handler(req, res) {
  return handleApiRequest(req, res);
}
