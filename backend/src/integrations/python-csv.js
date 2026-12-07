// Lectura de archivos CSV con Python (RF-017, PV-06): proceso sin shell, con timeout y salida JSON (SEC-22).
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from '../lib/errors.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/python/process_csv.py', import.meta.url));
const DEFAULT_TIMEOUT_MS = 10_000; // RNF-018

function failure(cause) {
  return new AppError(500, 'csv_processor_failed', { cause });
}

/** Ejecuta el script y resuelve con el JSON que escribe en la salida estándar. */
function runScript(pythonBin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    // -I: modo aislado de Python (ignora variables de entorno y el directorio de trabajo).
    const child = spawn(pythonBin, ['-I', SCRIPT, ...args], { shell: false, timeout: timeoutMs });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('error', (error) => reject(failure(error)));
    child.on('close', (exitCode) => {
      if (exitCode !== 0) return reject(failure(new Error(`exit code ${exitCode}`)));
      try {
        return resolve(JSON.parse(stdout)); // el servicio vuelve a validar cada fila antes de guardar
      } catch (error) {
        return reject(failure(error));
      }
    });
  });
}

/**
 * Crea el procesador de CSV. Recibe la configuración ya leída: no accede a process.env (NODE-08).
 * @param {{ pythonBin: string, timeoutMs?: number }} options
 * @returns {(input: { buffer: Buffer, headers: string[], required: string[] }) => Promise<{
 *   rows: { row: number, values: string[] }[],
 *   errors: { row: number, column: number | null, code: string, params: object }[],
 * }>}
 */
export function createCsvProcessor({ pythonBin, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  return async function processCsv({ buffer, headers, required }) {
    // SEC-22: la ruta la genera el servidor; el nombre original del archivo nunca llega al proceso.
    const filePath = join(tmpdir(), `sgc-csv-${randomUUID()}.csv`);
    try {
      await writeFile(filePath, buffer, { mode: 0o600, flag: 'wx' });
      return await runScript(
        pythonBin,
        [filePath, headers.join(','), required.join(',')],
        timeoutMs,
      );
    } catch (error) {
      throw error instanceof AppError ? error : failure(error);
    } finally {
      await rm(filePath, { force: true });
    }
  };
}
