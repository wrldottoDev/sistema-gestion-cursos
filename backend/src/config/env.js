// Único lector de process.env (ARC-11, NODE-08, RNF-046). Falla al arrancar si falta algo requerido.
import { loadEnv } from './load-env.js';

export const env = loadEnv(process.env);
