import { pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2Async = promisify(pbkdf2);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await pbkdf2Async(password, salt, 600000, 32, 'sha256');

  return `pbkdf2_sha256$600000$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split('$');

  if (parts.length !== 4) {
    return false;
  }

  const [algorithm, iterationsText, saltBase64, hashBase64] = parts;

  if (algorithm !== 'pbkdf2_sha256' || iterationsText !== '600000') {
    return false;
  }

  const iterations = Number(iterationsText);
  const salt = Buffer.from(saltBase64, 'base64');
  const storedHashBytes = Buffer.from(hashBase64, 'base64');

  if (salt.length !== 16 || storedHashBytes.length !== 32) {
    return false;
  }

  if (salt.toString('base64') !== saltBase64 || storedHashBytes.toString('base64') !== hashBase64) {
    return false;
  }

  const computedHash = await pbkdf2Async(password, salt, iterations, 32, 'sha256');

  return timingSafeEqual(computedHash, storedHashBytes);
}
