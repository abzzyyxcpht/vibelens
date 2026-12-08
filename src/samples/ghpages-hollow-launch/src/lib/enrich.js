import axios from 'axios';
import { generateCopy } from 'ai-autopilot-sdk';

const client = axios.create({ baseURL: '/api' });

export async function generateWeeklyCopy(rows) {
  await client.post('/events', { count: rows.length });
  return generateCopy({ prompt: 'weekly revenue summary' });
}
