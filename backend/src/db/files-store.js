// Almacén de archivos binarios en GridFS, bucket `files` (DB: 11 §6.8). Lo comparten fotos y adjuntos.
import { GridFSBucket } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';

export function createFilesStore(db) {
  const bucket = new GridFSBucket(db, { bucketName: 'files' });
  return {
    /**
     * Guarda el búfer con un nombre aleatorio; el nombre original queda solo como metadato (SEC-13).
     * @returns {Promise<import('mongodb').ObjectId>} Identificador del archivo.
     */
    async save({ buffer, fileName, contentType, ownerId }) {
      const upload = bucket.openUploadStream(randomUUID(), {
        metadata: { fileName, contentType, ownerId },
      });
      upload.end(buffer);
      await once(upload, 'finish');
      return upload.id;
    },
    /** Envía el contenido al flujo de destino (por ejemplo, la respuesta HTTP). */
    stream: (fileId, destination) => pipeline(bucket.openDownloadStream(fileId), destination),
    /** Devuelve el documento de GridFS o null si no existe. */
    findInfo: (fileId) => bucket.find({ _id: fileId }).next(),
    remove: (fileId) => bucket.delete(fileId),
  };
}
