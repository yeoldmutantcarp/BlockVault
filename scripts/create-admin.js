import 'dotenv/config';
import readline from 'node:readline';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db.js';
import { hashPassword, newId } from '../src/security.js';
import { validateEmail, validatePassword, validateUsername } from '../src/validation.js';

function ask(question) {
  const interfaceHandle = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => interfaceHandle.question(question, (answer) => {
    interfaceHandle.close();
    resolve(answer.trim());
  }));
}

function askSecret(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
      reject(new Error('Run this command in an interactive terminal so the password can be hidden.'));
      return;
    }
    process.stdout.write(question);
    let value = '';
    const onData = (chunk) => {
      const input = chunk.toString('utf8');
      for (const character of input) {
        if (character === '\u0003') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          reject(new Error('Cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') value = value.slice(0, -1);
        else if (character >= ' ') value += character;
      }
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

async function main() {
  const config = loadConfig();
  const username = validateUsername(await ask('Admin username: '));
  const email = validateEmail(await ask('Admin email: '));
  const password = validatePassword(await askSecret('Admin password (hidden, 12+ characters): '));
  const confirm = await askSecret('Repeat password: ');
  if (password !== confirm) throw new Error('Passwords do not match.');

  const db = createDatabase(config.databasePath);
  try {
    const duplicate = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE')
      .get(username, email);
    if (duplicate) throw new Error('That username or email already exists. Choose a different value or promote the account manually in the database.');
    const id = newId();
    const passwordHash = await hashPassword(password);
    db.prepare("INSERT INTO users(id, username, email, password_hash, role) VALUES (?, ?, ?, ?, 'admin')")
      .run(id, username, email, passwordHash);
    console.log(`Administrator account created for ${username}.`);
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
