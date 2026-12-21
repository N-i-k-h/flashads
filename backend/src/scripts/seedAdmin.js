import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { Admin } from '../models/Admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function getArgValue(flag) {
  const prefix = `--${flag}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() : '';
}

async function seedAdmin() {
  try {
    await connectDatabase();
  } catch (err) {
    console.error('[Seed] Cannot seed admin: MongoDB connection failed —', err.message);
    process.exit(1);
  }

  let name = getArgValue('name') || process.env.ADMIN_NAME?.trim() || '';
  let email = getArgValue('email') || process.env.ADMIN_EMAIL?.trim() || '';
  let password = getArgValue('password') || process.env.ADMIN_PASSWORD?.trim() || '';

  if (!name || !email || !password) {
    const rl = readline.createInterface({ input, output });
    try {
      if (!name) name = (await rl.question('Admin Name: ')).trim();
      if (!email) email = (await rl.question('Admin Email: ')).trim();
      if (!password) password = (await rl.question('Admin Password (min 8 chars): ')).trim();
    } finally {
      rl.close();
    }
  }

  if (!name || !email || password.length < 8) {
    console.error('[Seed] Name, valid email, and a password of at least 8 characters are required.');
    await disconnectDatabase();
    process.exit(1);
  }

  const existing = await Admin.findOne({ email: email.toLowerCase() });
  if (existing) {
    existing.name = name;
    existing.password = password;
    existing.role = 'superadmin';
    await existing.save();
    console.log(`[Seed] Updated existing admin account: ${existing.email}`);
  } else {
    const created = await Admin.create({
      name,
      email: email.toLowerCase(),
      password,
      role: 'superadmin',
    });
    console.log(`[Seed] Created initial admin account: ${created.email}`);
  }

  await disconnectDatabase();
}

seedAdmin().catch(async (err) => {
  console.error('[Seed] Failed:', err.message);
  await disconnectDatabase();
  process.exit(1);
});
