export type ErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'DUPLICATE'
  | 'INSUFFICIENT_STOCK'
  | 'BUSINESS_MISMATCH'
  | 'INVALID_STATE'
  | 'BACKUP_INVALID'
  | 'PERMISSION'
  | 'UNEXPECTED';

/** Error con mensaje seguro para mostrar al usuario final. */
export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, userMessage: string, options?: { cause?: unknown }) {
    super(userMessage);
    this.name = 'AppError';
    this.code = code;
    if (options?.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

export function validationError(message: string): AppError {
  return new AppError('VALIDATION', message);
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

/** Texto apto para el usuario: nunca expone detalles técnicos. */
export function userMessage(err: unknown, fallback = 'Ocurrió un problema. Intenta de nuevo.'): string {
  if (isAppError(err)) return err.message;
  return fallback;
}

const UNIQUE_HINTS: Array<[RegExp, string]> = [
  [/categories\.business_id|ux_categories_business_name/i, 'Ya existe una categoría con ese nombre en este negocio.'],
  [/ux_barcodes_active_code|product_barcodes/i, 'Ese código ya está asignado a otro producto activo de este negocio.'],
  [/ux_products_active_internal_code|internal_code/i, 'Ese código interno ya está asignado a otro producto activo.'],
  [/ux_sales_business_folio/i, 'No se pudo generar el folio de la venta. Intenta de nuevo.'],
];

/** Traduce errores de SQLite a errores de aplicación comprensibles. */
export function translateDbError(err: unknown): AppError {
  if (isAppError(err)) return err;
  const raw = err instanceof Error ? err.message : String(err);
  if (/UNIQUE constraint failed/i.test(raw)) {
    for (const [re, msg] of UNIQUE_HINTS) {
      if (re.test(raw)) return new AppError('DUPLICATE', msg, { cause: err });
    }
    return new AppError('DUPLICATE', 'Ya existe un registro con esos datos.', { cause: err });
  }
  if (/FOREIGN KEY constraint failed/i.test(raw)) {
    return new AppError('BUSINESS_MISMATCH', 'La operación hace referencia a datos que no pertenecen a este negocio.', {
      cause: err,
    });
  }
  if (/sin un movimiento|no se puede (modificar|eliminar)|utiliza la cancelación/i.test(raw)) {
    return new AppError('INVALID_STATE', 'Esta operación no está permitida para proteger el historial.', { cause: err });
  }
  return new AppError('UNEXPECTED', 'Ocurrió un problema al guardar la información. Intenta de nuevo.', { cause: err });
}
