import { Types } from 'mongoose';
import { AppError } from './errors';

/** Convierte un id de la URL a ObjectId; un id mal formado es simplemente "no encontrado". */
export function oid(value: string, what = 'Recurso'): Types.ObjectId {
  if (!Types.ObjectId.isValid(value) || String(new Types.ObjectId(value)) !== value) {
    throw new AppError('NOT_FOUND', `${what} no encontrado.`);
  }
  return new Types.ObjectId(value);
}
