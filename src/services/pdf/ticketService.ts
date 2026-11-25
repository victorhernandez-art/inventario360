import type { SqlExecutor } from '../database/types';
import type { FileStore } from '../files/types';
import { bytesToBase64 } from '../../utils/base64';
import { getBusiness } from '../business/businessService';
import { getSaleWithDetails } from '../sales/saleService';
import { getBusinessSettings } from '../settings/settingsService';
import { buildTicketModel, renderTicketPdf, ticketFileName, ticketShareText, type TicketModel } from './ticketPdf';

export interface TicketDocument {
  model: TicketModel;
  logoDataUrl: string | null;
  bytes: Uint8Array;
  fileName: string;
  shareText: string;
}

/** Arma el comprobante de una venta (modelo para pantalla + PDF) con los datos actuales del negocio. */
export async function buildTicketDocument(db: SqlExecutor, files: FileStore, businessId: string, saleId: string): Promise<TicketDocument> {
  const [business, settings, data] = await Promise.all([
    getBusiness(db, businessId),
    getBusinessSettings(db, businessId),
    getSaleWithDetails(db, businessId, saleId),
  ]);
  const model = buildTicketModel(business, settings, data);
  let logo: string | null = null;
  if (model.showLogo && business.logo_path) {
    try {
      logo = `data:image/jpeg;base64,${bytesToBase64(await files.read(business.logo_path))}`;
    } catch {
      logo = null;
    }
  }
  return {
    model,
    logoDataUrl: logo,
    bytes: renderTicketPdf(model, logo),
    fileName: ticketFileName(model.folio),
    shareText: ticketShareText(model, business.name),
  };
}
