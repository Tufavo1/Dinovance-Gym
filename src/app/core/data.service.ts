import { Injectable, inject } from '@angular/core';

import { quotaMessage } from './quota-error';
import { csvToWorkouts, jsonToWorkouts, workoutsToCsv, type ExportedWorkout, type ImportParse } from './data/export';
import { SupabaseService } from './supabase.service';

export interface ImportResult {
  imported: number;
  skipped_existing: number;
  rejected: { index: number; started_at: string | null; error: string }[];
  /** Filas del archivo que no se pudieron leer. */
  parseErrors: string[];
}

export interface AuditEntry {
  id: number;
  table_name: string;
  /** 'INSERT' = alta de una publicación o de una autorización de ejercicio (migración 031). */
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  changed_at: string;
  old_data: Record<string, unknown>;
  new_data: Record<string, unknown> | null;
}

/** Entrenamientos por llamada de importación. */
export const IMPORT_BATCH = 200;

/** Mensaje claro cuando la importación se corta a la mitad (tope diario, sesión, red). */
export function importStopMessage(error: { message?: string; code?: string }, done: number, total: number): string {
  const full = quotaMessage(error);
  if (full) return `${full} Se procesaron ${done} de ${total} entrenamientos; los ya importados se conservan.`;
  const quota = /l[ií]mite|cuota|demasiad|too many|limit/i.test(error.message ?? '') || error.code === '53400';
  const why = quota
    ? 'Se alcanzó el límite de importación permitido por ahora.'
    : 'Falló la conexión o el servidor rechazó el lote.';
  return `${why} Se procesaron ${done} de ${total} entrenamientos; vuelve a importar el mismo archivo más tarde: los ya importados se omiten.`;
}

/** Exportación, importación e historial de modificaciones de los datos propios. */
@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly sb = inject(SupabaseService).client;

  /** Respaldo completo en JSON (solo los datos de quien tiene la sesión). */
  async exportJson(): Promise<string> {
    const { data, error } = await this.sb.rpc('export_my_data');
    if (error) throw error;
    // Sin indentación: el respaldo de un historial largo pesa la mitad.
    return JSON.stringify(data);
  }

  /** Todas las series registradas en CSV (una fila por serie). */
  async exportCsv(): Promise<string> {
    const { data, error } = await this.sb.rpc('export_my_data');
    if (error) throw error;
    return workoutsToCsv(((data as { workouts?: ExportedWorkout[] })?.workouts ?? []) as ExportedWorkout[]);
  }

  /**
   * Importa entrenamientos desde un respaldo JSON o un CSV de series. No duplica los ya existentes.
   * Se envían en lotes de 200 (el servidor rechaza más de 2000 o 5 MB por llamada, y puede limitar los
   * entrenamientos importados por día): un respaldo grande se reimporta completo. Si un lote falla, se
   * detiene y se devuelve lo importado hasta ahí con el motivo en `parseErrors`; reintentar es seguro
   * porque los ya importados se omiten.
   */
  async importFile(
    name: string,
    text: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<ImportResult> {
    const parsed: ImportParse = /\.csv$/i.test(name) ? csvToWorkouts(text) : jsonToWorkouts(text);
    const total = parsed.workouts.length;
    const result: ImportResult = { imported: 0, skipped_existing: 0, rejected: [], parseErrors: [...parsed.errors] };
    for (let i = 0; i < total; i += IMPORT_BATCH) {
      onProgress?.(i, total);
      const { data, error } = await this.sb.rpc('import_my_workouts', {
        p_workouts: parsed.workouts.slice(i, i + IMPORT_BATCH),
      });
      if (error) {
        if (i === 0) throw error;
        result.parseErrors.push(importStopMessage(error, i, total));
        return result;
      }
      const batch = data as Omit<ImportResult, 'parseErrors'>;
      result.imported += batch.imported;
      result.skipped_existing += batch.skipped_existing;
      // El índice de un rechazo es relativo al lote: se reubica en el archivo completo.
      result.rejected.push(...batch.rejected.map((r) => ({ ...r, index: r.index + i })));
    }
    onProgress?.(total, total);
    return result;
  }

  /** Últimas modificaciones o borrados de registros ya guardados. */
  async audit(limit = 30): Promise<AuditEntry[]> {
    const { data, error } = await this.sb
      .from('audit_log')
      .select('id,table_name,action,changed_at,old_data,new_data')
      .order('changed_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as AuditEntry[];
  }

  /** Ofrece el archivo para descargar en el navegador. */
  download(filename: string, content: string, type: string): void {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
}
