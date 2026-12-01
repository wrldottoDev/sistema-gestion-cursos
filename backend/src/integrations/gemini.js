// Cliente de Gemini usado solo desde el servidor (RNF-010, SEC-17). Traduce los fallos a 502/504.
import { GoogleGenAI } from '@google/genai';
import { AppError } from '../lib/errors.js';

export function createGemini(env) {
  const ai = env.geminiApiKey ? new GoogleGenAI({ apiKey: env.geminiApiKey }) : null;
  return {
    /**
     * Genera texto separando la instrucción del sistema del texto del usuario (SEC-27).
     * @param {{ systemInstruction: string, prompt: string }} input
     * @returns {Promise<string>}
     */
    async generateText({ systemInstruction, prompt }) {
      if (!ai) throw new AppError(503, 'integration_not_configured');
      try {
        const response = await ai.models.generateContent({
          model: env.geminiModel,
          contents: prompt,
          config: { systemInstruction, abortSignal: AbortSignal.timeout(env.geminiTimeoutMs) },
        });
        return response.text ?? '';
      } catch (error) {
        const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
        throw new AppError(timedOut ? 504 : 502, timedOut ? 'ai_timeout' : 'ai_unavailable', {
          cause: error,
        });
      }
    },
  };
}
