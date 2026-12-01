import React, { useEffect, useMemo, useState } from 'react';
import { api, upload, uploadFiles } from './api.js';

const DEMO_GAMES = Array.from({ length: 34 }, (_, index) => ({
  id: `demo-game-${index + 1}`,
  sequence_number: index + 1,
  display_name: `Partido de demostración ${index + 1}`,
}));

const DEMO_PREVIEW = {
  totalRows: 120,
  counts: { included: 112, excluded: 5, review: 3, duplicates: 0 },
  matchStrategies: { exact: 100, order_section_seat_alias: 10, order_seat_unique: 2 },
  sha256: 'vista-local-sin-escritura',
};

const DEMO_DOUBLEHEADER_PREVIEW = {
  mode: 'doubleheader',
  rule: { cutoff: '16:40' },
  files: {
    first: { filename: 'primer-juego.xlsx', totalRows: 500, counts: { included: 272, excluded: 228, duplicates: 0, review: 0 }, sha256: 'demo-primer-juego' },
    second: { filename: 'segundo-juego.xlsx', totalRows: 600, counts: { included: 235, excluded: 346, duplicates: 19, review: 0 }, sha256: 'demo-segundo-juego' },
  },
  summary: {
    firstReportPrograms: 272,
    secondReportPrograms: 235,
    overlap: 141,
    secondOnlyBeforeCutoff: 21,
    secondOnlyAtOrAfterCutoff: 73,
    firstGameAttendance: 293,
    secondGameAttendance: 366,
    totalAttendance: 659,
    review: 0,
  },
  warnings: ['El primer reporte contiene accesos fechados el 28 y 29 de noviembre; la regla excepcional los conciliará por partido seleccionado.'],
};

const PREVIEW_METRICS = [
  { key: 'included', label: 'Incluidas', description: 'Contarán como visita' },
  { key: 'excluded', label: 'Excluidas', description: 'No pertenecen al programa' },
  { key: 'duplicates', label: 'Duplicadas', description: 'No suman otra visita' },
  { key: 'review', label: 'Por revisar', description: 'Deben resolverse' },
];

const DOUBLEHEADER_METRICS = [
  { key: 'firstGameAttendance', label: 'Primer partido', description: 'Visitas asignadas' },
  { key: 'secondGameAttendance', label: 'Segundo partido', description: 'Visitas asignadas' },
  { key: 'totalAttendance', label: 'Total', description: 'Visitas de ambos juegos' },
  { key: 'overlap', label: 'En ambos archivos', description: 'Sin triplicar visitas' },
  { key: 'secondOnlyBeforeCutoff', label: 'Solo 2.º reporte, antes', description: 'Reciben dos visitas' },
  { key: 'secondOnlyAtOrAfterCutoff', label: 'Solo 2.º reporte, desde', description: 'Reciben una visita' },
];

const MATCH_STRATEGY_LABELS = {
  exact: 'Coincidencia exacta',
  historical_alias: 'Continuidad histórica',
  order_section_seat_alias: 'Equivalencia de zona',
  order_seat_unique: 'Orden y butaca única',
};

function fileReviewCount(fileSummary) {
  return Number(fileSummary?.counts?.review || fileSummary?.review || 0);
}

function reviewCountFor(preview, mode) {
  if (!preview) return 0;
  if (mode !== 'doubleheader') return Number(preview.counts?.review || 0);
  if (preview.summary?.review !== undefined) return Number(preview.summary.review || 0);
  return fileReviewCount(preview.files?.first) + fileReviewCount(preview.files?.second);
}

function FileSummary({ title, file }) {
  const counts = file?.counts || {};
  return (
    <article className="doubleheader-file-summary">
      <div>
        <p className="eyebrow">{title}</p>
        <strong>{file?.filename || 'Reporte XLSX'}</strong>
        <small>{Number(file?.totalRows || 0).toLocaleString('es-MX')} filas leídas</small>
      </div>
      <dl>
        <div><dt>Incluidas</dt><dd>{Number(counts.included || 0).toLocaleString('es-MX')}</dd></div>
        <div><dt>Excluidas</dt><dd>{Number(counts.excluded || 0).toLocaleString('es-MX')}</dd></div>
        <div><dt>Duplicadas</dt><dd>{Number(counts.duplicates || 0).toLocaleString('es-MX')}</dd></div>
        <div><dt>Por revisar</dt><dd>{Number(counts.review || 0).toLocaleString('es-MX')}</dd></div>
      </dl>
      {file?.sha256 ? <small className="preview-hash">SHA-256: {file.sha256}</small> : null}
    </article>
  );
}

export default function ImportPanel({ demo = false }) {
  const [mode, setMode] = useState('single');
  const [file, setFile] = useState(null);
  const [secondFile, setSecondFile] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [preview, setPreview] = useState(null);
  const [games, setGames] = useState(() => (demo ? DEMO_GAMES : []));
  const [gameId, setGameId] = useState('');
  const [secondGameId, setSecondGameId] = useState('');
  const [cutoff, setCutoff] = useState('16:40');
  const [reportStatus, setReportStatus] = useState('closed');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const reviewCount = reviewCountFor(preview, mode);
  const hasPendingReview = reviewCount > 0;
  const matchStrategies = Object.entries(preview?.matchStrategies || {})
    .filter(([, count]) => Number(count) > 0);
  const selectedGamesAreDifferent = !gameId || !secondGameId || gameId !== secondGameId;
  const canPreview = mode === 'doubleheader'
    ? Boolean(file && secondFile && gameId && secondGameId && cutoff && selectedGamesAreDifferent && !busy)
    : Boolean(file && gameId && !busy);

  const gameById = useMemo(
    () => new Map(games.map((game) => [game.id, game])),
    [games],
  );

  useEffect(() => {
    if (demo) return undefined;
    const controller = new AbortController();
    api('/api/games', { signal: controller.signal })
      .then((data) => setGames(data.items || []))
      .catch((reason) => {
        if (reason.name !== 'AbortError') setError(reason.message);
      });
    return () => controller.abort();
  }, [demo]);

  const clearSelection = () => {
    setPreview(null);
    setFile(null);
    setSecondFile(null);
    setGameId('');
    setSecondGameId('');
    setFileInputKey((current) => current + 1);
  };

  const changeMode = (nextMode) => {
    setMode(nextMode);
    clearSelection();
    setError('');
    setNotice('');
  };

  const run = async (confirm = false) => {
    if (confirm && hasPendingReview) {
      setError('Resuelve las filas por revisar antes de confirmar la importación.');
      return;
    }
    if (mode === 'doubleheader' && gameId === secondGameId) {
      setError('Selecciona dos partidos diferentes para la doble cartelera.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (demo) {
        if (confirm) {
          setNotice('✓ Vista demostrativa: no se guardó información.');
          clearSelection();
        } else {
          setPreview(mode === 'doubleheader' ? DEMO_DOUBLEHEADER_PREVIEW : DEMO_PREVIEW);
        }
        return;
      }

      if (mode === 'doubleheader') {
        const params = new URLSearchParams({ firstGameId: gameId, secondGameId, cutoff });
        if (confirm) params.set('reportStatus', reportStatus);
        const endpoint = `/api/admin/imports/doubleheader/${confirm ? 'confirm' : 'preview'}?${params}`;
        const data = await uploadFiles(endpoint, { firstFile: file, secondFile });
        if (confirm) {
          setNotice('✓ Doble cartelera confirmada: las asistencias de ambos partidos quedaron conciliadas.');
          clearSelection();
        } else {
          setPreview(data);
        }
        return;
      }

      const endpoint = confirm
        ? `/api/admin/imports/confirm?kind=access&gameId=${encodeURIComponent(gameId)}&reportStatus=${reportStatus}`
        : `/api/admin/imports/preview?kind=access&gameId=${encodeURIComponent(gameId)}`;
      const data = await upload(endpoint, file);
      if (confirm) {
        setNotice(`✓ Importación confirmada: ${data.summary.inserted} asistencias nuevas y ${data.summary.alreadyCounted} ya contabilizadas.`);
        clearSelection();
      } else {
        setPreview(data);
      }
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel import">
      <p className="eyebrow">SOLO ADMINISTRADOR</p>
      <h2>Importar asistencias</h2>
      <p className="hint">Carga reportes detallados de accesos y revisa el resultado antes de escribir información.</p>

      <div className="import-mode" role="group" aria-label="Tipo de importación">
        <button type="button" className={mode === 'single' ? 'active' : ''} onClick={() => changeMode('single')}>Partido habitual</button>
        <button type="button" className={mode === 'doubleheader' ? 'active' : ''} onClick={() => changeMode('doubleheader')}>Doble cartelera</button>
      </div>

      {mode === 'doubleheader' ? (
        <div className="doubleheader-rule" role="note">
          <strong>Regla excepcional de doble cartelera</strong>
          <p>
            Cada butaca incluida en el primer reporte recibe dos visitas. Si una butaca aparece únicamente en el segundo,
            recibe dos visitas cuando su primer acceso es anterior a las {cutoff || '16:40'} y una visita desde esa hora.
          </p>
        </div>
      ) : null}

      <div className="steps" aria-label="Proceso de importación">
        <b>1 {mode === 'doubleheader' ? 'Dos archivos' : 'Archivo'}</b><b>2 Partido y corte</b><b>3 Revisión</b><b>4 Confirmación</b>
      </div>

      {mode === 'single' ? (
        <div className="import-controls">
          <label>
            Partido
            <select value={gameId} onChange={(event) => { setGameId(event.target.value); setPreview(null); }} required>
              <option value="">Selecciona un partido</option>
              {games.map((game) => <option value={game.id} key={game.id}>{game.sequence_number}. {game.display_name}</option>)}
            </select>
            <small>{games.length} de 34 partidos configurados</small>
          </label>
          <label>
            Tipo de corte
            <select value={reportStatus} onChange={(event) => { setReportStatus(event.target.value); setPreview(null); }}>
              <option value="partial">Parcial</option><option value="closed">Cerrado</option>
            </select>
          </label>
          <label>
            Reporte de asistencias
            <input key={`single-${fileInputKey}`} type="file" accept=".xlsx" onChange={(event) => { setFile(event.target.files[0] || null); setPreview(null); }} />
          </label>
          <button type="button" disabled={!canPreview} onClick={() => run(false)}>{busy ? 'Analizando…' : 'Previsualizar'}</button>
        </div>
      ) : (
        <div className="doubleheader-controls">
          <fieldset>
            <legend>Primer partido del día</legend>
            <label>
              Partido del primer juego
              <select value={gameId} onChange={(event) => { setGameId(event.target.value); setPreview(null); }} required>
                <option value="">Selecciona el primer partido</option>
                {games.map((game) => <option value={game.id} key={game.id} disabled={game.id === secondGameId}>{game.sequence_number}. {game.display_name}</option>)}
              </select>
            </label>
            <label>
              Reporte del primer partido
              <input key={`first-${fileInputKey}`} type="file" accept=".xlsx" onChange={(event) => { setFile(event.target.files[0] || null); setPreview(null); }} />
            </label>
          </fieldset>
          <fieldset>
            <legend>Segundo partido del día</legend>
            <label>
              Partido del segundo juego
              <select value={secondGameId} onChange={(event) => { setSecondGameId(event.target.value); setPreview(null); }} required>
                <option value="">Selecciona el segundo partido</option>
                {games.map((game) => <option value={game.id} key={game.id} disabled={game.id === gameId}>{game.sequence_number}. {game.display_name}</option>)}
              </select>
            </label>
            <label>
              Reporte del segundo partido
              <input key={`second-${fileInputKey}`} type="file" accept=".xlsx" onChange={(event) => { setSecondFile(event.target.files[0] || null); setPreview(null); }} />
            </label>
          </fieldset>
          <div className="doubleheader-settings">
            <label>
              Hora de corte
              <input type="time" step="60" value={cutoff} onChange={(event) => { setCutoff(event.target.value); setPreview(null); }} />
              <small>Antes del corte: dos visitas. Desde el corte: una.</small>
            </label>
            <label>
              Tipo de corte
              <select value={reportStatus} onChange={(event) => { setReportStatus(event.target.value); setPreview(null); }}>
                <option value="partial">Parcial</option><option value="closed">Cerrado</option>
              </select>
            </label>
            <button type="button" disabled={!canPreview} onClick={() => run(false)}>{busy ? 'Analizando ambos reportes…' : 'Previsualizar doble cartelera'}</button>
          </div>
          {!selectedGamesAreDifferent ? <p className="field-error">Selecciona dos partidos diferentes.</p> : null}
        </div>
      )}

      {error ? <div className="error" role="alert">⚠ {error}</div> : null}
      {notice ? <div className="success" role="status">{notice}</div> : null}

      {preview && mode === 'single' ? (
        <div className="preview">
          <h3>Resultado antes de escribir</h3>
          <div className="preview-summary" aria-label="Resumen de la revisión">
            <div className="preview-metric total"><b>{preview.totalRows}</b><span>Filas leídas</span><small>Total del reporte</small></div>
            {PREVIEW_METRICS.map(({ key, label, description }) => (
              <div className={`preview-metric ${key}`} key={key}><b>{preview.counts?.[key] || 0}</b><span>{label}</span><small>{description}</small></div>
            ))}
          </div>
          {matchStrategies.length ? (
            <section className="match-strategies" aria-labelledby="match-strategies-title">
              <h4 id="match-strategies-title">Cómo se conciliaron las incluidas</h4>
              <p className="hint">Estas estrategias explican cómo se vinculó cada acceso con el padrón.</p>
              <div className="strategy-grid">
                {matchStrategies.map(([strategy, count]) => <div className="strategy-item" key={strategy}><b>{count}</b><span>{MATCH_STRATEGY_LABELS[strategy] || strategy}</span></div>)}
              </div>
            </section>
          ) : null}
          <small className="preview-hash">SHA-256: {preview.sha256}</small>
          <p>Verifica el partido y el estado del corte. La confirmación se ejecutará en una sola transacción.</p>
          {hasPendingReview ? (
            <p className="review-blocker" role="status">⚠ {reviewCount} {reviewCount === 1 ? 'fila requiere' : 'filas requieren'} revisión. Resuélvela antes de confirmar.</p>
          ) : <p className="preview-ready" role="status">✓ Sin filas pendientes de revisión.</p>}
          <button className="confirm" type="button" disabled={busy || !gameId || hasPendingReview} onClick={() => run(true)}>{busy ? 'Guardando…' : 'Confirmar importación'}</button>
        </div>
      ) : null}

      {preview && mode === 'doubleheader' ? (
        <div className="preview doubleheader-preview">
          <div className="doubleheader-preview-heading">
            <div><p className="eyebrow">VISTA PREVIA SIN ESCRITURA</p><h3>Resultado de la doble cartelera</h3></div>
            <span>Corte: {preview.rule?.cutoff || cutoff}</span>
          </div>
          <div className="doubleheader-metrics" aria-label="Resumen de la doble cartelera">
            {DOUBLEHEADER_METRICS.map(({ key, label, description }) => (
              <div className={`preview-metric ${key === 'totalAttendance' ? 'included' : ''}`} key={key}>
                <b>{Number(preview.summary?.[key] || 0).toLocaleString('es-MX')}</b><span>{label}</span><small>{description}</small>
              </div>
            ))}
          </div>
          <div className="doubleheader-files">
            <FileSummary title={gameById.get(gameId)?.display_name || 'Primer partido'} file={preview.files?.first} />
            <FileSummary title={gameById.get(secondGameId)?.display_name || 'Segundo partido'} file={preview.files?.second} />
          </div>
          {preview.warnings?.length ? (
            <div className="doubleheader-warnings" role="status"><strong>Observaciones antes de confirmar</strong><ul>{preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>
          ) : null}
          <p>La confirmación guardará ambos partidos en una sola transacción. Si ocurre un error, no se escribirá ninguna asistencia.</p>
          {hasPendingReview ? (
            <p className="review-blocker" role="status">⚠ {reviewCount} {reviewCount === 1 ? 'fila requiere' : 'filas requieren'} revisión. Resuélvela antes de confirmar.</p>
          ) : <p className="preview-ready" role="status">✓ Los dos reportes están listos para confirmar.</p>}
          <button className="confirm" type="button" disabled={busy || hasPendingReview || !gameId || !secondGameId} onClick={() => run(true)}>
            {busy ? 'Guardando ambos partidos…' : 'Confirmar doble cartelera'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
