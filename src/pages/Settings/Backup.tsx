import { useRef, useState } from 'react';
import { AlertTriangle, DatabaseBackup, Download, FileUp, Share2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import {
  createBackup,
  inspectBackup,
  markBackupDone,
  restoreBackup,
  type BackupSummary,
  type InspectedBackup,
} from '../../services/backup/backupService';
import { saveToDocuments, shareFile } from '../../services/files/shareService';
import { GLOBAL_KEYS, getGlobalSetting } from '../../services/settings/settingsService';
import { formatDateTime } from '../../utils/dates';
import { Banner } from '../../components/common/Feedback';
import { Button } from '../../components/common/Button';
import { PageHeader } from '../../components/common/Layout';
import { Modal } from '../../components/modals/Modal';

const BACKUP_MIME = 'application/octet-stream';

export default function Backup() {
  const { db, files, reload, toast, reportError } = useApp();
  const [busy, setBusy] = useState<null | 'share' | 'save' | 'inspect' | 'restore'>(null);
  const [pending, setPending] = useState<{ bytes: Uint8Array; info: InspectedBackup } | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { data: lastBackup, reload: reloadLast } = useData(() => getGlobalSetting(db, GLOBAL_KEYS.lastBackupAt), []);

  const make = async (): Promise<BackupSummary> => createBackup(db, files);

  const exportShare = async () => {
    setBusy('share');
    try {
      const b = await make();
      await shareFile({ fileName: b.fileName, bytes: b.bytes, mime: BACKUP_MIME, title: 'Respaldo de INVENTARIO 360' });
      await markBackupDone(db);
      reloadLast();
      toast('Respaldo creado', 'success');
    } catch (err) {
      reportError(err, 'backup-share');
    } finally {
      setBusy(null);
    }
  };

  const exportSave = async () => {
    setBusy('save');
    try {
      const b = await make();
      const where = await saveToDocuments(b.fileName, b.bytes, BACKUP_MIME);
      await markBackupDone(db);
      reloadLast();
      toast(`Respaldo guardado en ${where}`, 'success');
    } catch (err) {
      reportError(err, 'backup-save');
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('inspect');
    setResult(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = await inspectBackup(bytes);
      setPending({ bytes, info });
    } catch (err) {
      reportError(err, 'backup-inspect');
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
    }
  };

  const doRestore = async () => {
    if (!pending) return;
    setBusy('restore');
    try {
      const res = await restoreBackup(db, files, pending.bytes);
      setPending(null);
      await reload();
      setResult(`Respaldo restaurado. Se guardó una copia de seguridad de tu información anterior en: ${res.safetyBackupPath}`);
      toast('Información restaurada', 'success');
    } catch (err) {
      reportError(err, 'backup-restore');
    } finally {
      setBusy(null);
    }
  };

  const m = pending?.info.manifest;

  return (
    <>
      <PageHeader title="Respaldo y restauración" backTo="/more" />
      <Banner tone="warn" icon={<AlertTriangle size={22} />}>
        <div className="bold">Tus datos viven en este teléfono</div>
        INVENTARIO 360 funciona sin internet y guarda todo localmente. Si <strong>desinstalas la app</strong>, borras sus datos o pierdes el teléfono, tu información puede perderse. Crea respaldos con frecuencia y guárdalos fuera del teléfono (Drive, correo, WhatsApp).
      </Banner>

      <div className="card">
        <h2>Crear respaldo</h2>
        <p className="muted small" style={{ marginBottom: 10 }}>
          Incluye todos tus negocios, productos, ventas, inventario, configuración, fotografías y logotipos.
          {' '}{lastBackup ? `Último respaldo: ${formatDateTime(lastBackup)}.` : 'Aún no has creado un respaldo.'}
        </p>
        <div className="stack">
          <Button icon={<Share2 size={20} />} loading={busy === 'share'} onClick={exportShare}>Crear y compartir respaldo</Button>
          <Button variant="secondary" icon={<Download size={20} />} loading={busy === 'save'} onClick={exportSave}>Guardar respaldo en el teléfono</Button>
        </div>
      </div>

      <div className="card">
        <h2>Restaurar respaldo</h2>
        <p className="muted small" style={{ marginBottom: 10 }}>
          Elige un archivo <strong>.i360bak</strong>. Antes de restaurar se verifica su integridad y versión, se te pedirá confirmación y se guardará una copia de seguridad de tu información actual.
        </p>
        <input ref={input} type="file" style={{ display: 'none' }} onChange={(e) => onFile(e.target.files?.[0])} />
        <Button variant="outline" block icon={<FileUp size={20} />} loading={busy === 'inspect'} onClick={() => input.current?.click()}>Seleccionar archivo de respaldo</Button>
        {result && <div className="mt"><Banner tone="ok" icon={<DatabaseBackup size={22} />}>{result}</Banner></div>}
      </div>

      {pending && m && (
        <Modal
          title="Restaurar respaldo"
          onClose={() => busy !== 'restore' && setPending(null)}
          footer={
            <>
              <Button variant="outline" disabled={busy === 'restore'} onClick={() => setPending(null)}>Cancelar</Button>
              <Button variant="danger" loading={busy === 'restore'} onClick={doRestore}>Restaurar</Button>
            </>
          }
        >
          <Banner tone="ok">Archivo verificado: integridad correcta.</Banner>
          <div className="kpi"><span className="muted">Fecha del respaldo</span><span className="v">{formatDateTime(m.createdAt)}</span></div>
          <div className="kpi"><span className="muted">Versión de la app</span><span className="v">{m.appVersion}</span></div>
          <div className="kpi"><span className="muted">Negocios</span><span className="v">{m.tables.businesses}</span></div>
          <div className="kpi"><span className="muted">Productos</span><span className="v">{m.tables.products}</span></div>
          <div className="kpi"><span className="muted">Ventas</span><span className="v">{m.tables.sales}</span></div>
          <div className="kpi"><span className="muted">Fotografías y logotipos</span><span className="v">{m.files.length}</span></div>
          <div className="mt"><Banner tone="error" icon={<AlertTriangle size={22} />}>
            <strong>Se reemplazará toda la información actual</strong> de la app por la de este respaldo. Primero se guardará una copia de seguridad de tus datos actuales.
          </Banner></div>
        </Modal>
      )}
    </>
  );
}
