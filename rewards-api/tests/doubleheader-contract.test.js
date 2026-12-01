import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createApp } from '../src/app.js';
import { digest } from '../src/security.js';

const SESSION_COOKIE = 'charros_rewards_session';
const CSRF_COOKIE = 'charros_rewards_csrf';
const CSRF_TOKEN = 'csrf-token';
const FIRST_GAME_ID = 'game-17';
const SECOND_GAME_ID = 'game-19';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const config = {
  corsOrigin:'http://localhost:4174',
  cookieSecure:false,
  cookieSameSite:'lax',
  sessionKey:'session-key-for-tests-with-32-characters',
  passwordPepper:'password-pepper-for-tests-32-characters'
};

async function listen(app,t) {
  const server = await new Promise((resolve) => {
    const instance = app.listen(0,'127.0.0.1',() => resolve(instance));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function authenticatedAdministrator() {
  return {
    id:'00000000-0000-4000-8000-000000000001',
    email:'administrador@charrosdejalisco.com',
    display_name:'Administrador',
    role:'administrator',
    must_change_password:false,
    session_id:'00000000-0000-4000-8000-000000000002',
    csrf_digest:digest(CSRF_TOKEN,config.sessionKey)
  };
}

async function accessWorkbook(rows) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Hoja 1');
  sheet.addRow(['Reporte de Historial de Accesos']);
  sheet.addRow([]);
  sheet.addRow([
    'INGRESO','TIPO DE REGISTRO','ZONA','SECCIÓN','ASIENTO','NOMBRE',
    'CORREO ELECTRÓNICO','TELÉFONO','TIPO','COMPRA','CÓDIGO DE BARRAS',
    'PARÁMETRO','PATROCINADOR','DISPOSITIVO','RONDA','EVENTO LIGADO','PRECIO'
  ]);
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

const event = 'Charros de Jalisco: Abono VIP Charros LMP 2026-2027';
const accessRow = ({ scannedAt,order,seat,barcode }) => [
  scannedAt,'Entrada','VIP','215',seat,'Titular','-','-','Abono',order,barcode,
  '-','-','D','Principal',event,'1'
];

async function fixtureFiles() {
  const first = await accessWorkbook([
    // El primer reporte conserva una fecha de boleto reprogramado y debe advertir, no fallar.
    accessRow({ scannedAt:'28/11/26 17:20',order:'100',seat:'A-1',barcode:'first-a' }),
    accessRow({ scannedAt:'29/11/26 14:10',order:'400',seat:'A-4',barcode:'first-d' })
  ]);
  const second = await accessWorkbook([
    accessRow({ scannedAt:'29/11/26 18:00',order:'100',seat:'A-1',barcode:'second-a' }),
    accessRow({ scannedAt:'29/11/26 16:39',order:'200',seat:'A-2',barcode:'second-b' }),
    accessRow({ scannedAt:'29/11/26 16:40',order:'300',seat:'A-3',barcode:'second-c' })
  ]);
  return { first,second };
}

function formData(files) {
  const form = new FormData();
  form.append('firstFile',new Blob([files.first],{ type:XLSX_TYPE }),'J17.xlsx');
  form.append('secondFile',new Blob([files.second],{ type:XLSX_TYPE }),'J19.xlsx');
  return form;
}

function requestUrl(base,action,reportStatus='') {
  const params = new URLSearchParams({
    firstGameId:FIRST_GAME_ID,
    secondGameId:SECOND_GAME_ID,
    cutoff:'16:40'
  });
  if (reportStatus) params.set('reportStatus',reportStatus);
  return `${base}/api/admin/imports/doubleheader/${action}?${params}`;
}

function commonPoolQuery(sql) {
  if (sql.includes('SELECT u.*,s.id session_id')) {
    return { rowCount:1,rows:[authenticatedAdministrator()] };
  }
  if (sql.includes('UPDATE rewards_sessions')) return { rowCount:1,rows:[] };
  if (sql.includes('FROM rewards_program_aliases')) return { rowCount:0,rows:[] };
  if (sql.includes('SELECT id,order_number,zone,section,seat,segment')) {
    return { rowCount:4,rows:[
      { id:'program-a',order_number:'100',zone:'VIP',section:'215',seat:'A-1',segment:'VIP' },
      { id:'program-b',order_number:'200',zone:'VIP',section:'215',seat:'A-2',segment:'VIP' },
      { id:'program-c',order_number:'300',zone:'VIP',section:'215',seat:'A-3',segment:'VIP' },
      { id:'program-d',order_number:'400',zone:'VIP',section:'215',seat:'A-4',segment:'VIP' }
    ] };
  }
  if (sql.includes('SELECT id,actual_played_on::text played_on')) {
    return { rowCount:2,rows:[
      {
        id:FIRST_GAME_ID,played_on:'2026-11-29',scheduled_on:'2026-11-27',
        display_name:'Juego 17',sequence_number:17
      },
      {
        id:SECOND_GAME_ID,played_on:'2026-11-29',scheduled_on:'2026-11-29',
        display_name:'Juego 19',sequence_number:19
      }
    ] };
  }
  return null;
}

const authHeaders = {
  cookie:`${SESSION_COOKIE}=session-token; ${CSRF_COOKIE}=${CSRF_TOKEN}`,
  'x-csrf-token':CSRF_TOKEN
};

test('previsualiza los dos reportes sin escribir y expone la regla de las 16:40',async(t) => {
  let connected = false;
  const pool = {
    async query(sql) {
      const response = commonPoolQuery(sql);
      if (response) return response;
      throw new Error(`Consulta inesperada: ${sql}`);
    },
    async connect() { connected = true; throw new Error('La previsualización no debe abrir transacción'); }
  };
  const base = await listen(createApp({ pool,config }),t);
  const files = await fixtureFiles();
  const response = await fetch(requestUrl(base,'preview'),{
    method:'POST',headers:authHeaders,body:formData(files)
  });

  const body = await response.json();
  assert.equal(response.status,200,JSON.stringify(body));
  assert.equal(body.mode,'doubleheader');
  assert.deepEqual(body.rule,{
    cutoff:'16:40',beforeCutoff:'both_games',atOrAfterCutoff:'second_game_only'
  });
  assert.equal(body.summary.firstReportPrograms,2);
  assert.equal(body.summary.secondReportPrograms,3);
  assert.equal(body.summary.overlap,1);
  assert.equal(body.summary.secondOnlyBeforeCutoff,1);
  assert.equal(body.summary.secondOnlyAtOrAfterCutoff,1);
  assert.equal(body.summary.firstGameAttendance,3);
  assert.equal(body.summary.secondGameAttendance,4);
  assert.equal(body.summary.totalAttendance,7);
  assert.equal(body.summary.review,0);
  assert.equal(body.warnings.length,1);
  assert.match(body.warnings[0],/fecha distinta/i);
  assert.equal(connected,false);
});

test('confirma el lote en una transacción y un retry devuelve el mismo resultado sin duplicar',async(t) => {
  const transactionQueries = [];
  let importSequence = 0;
  let attendanceInserts = 0;
  let storedSummary = null;
  let batchInserts = 0;
  const client = {
    async query(sql,params=[]) {
      transactionQueries.push({ sql,params });
      if (['BEGIN','COMMIT','ROLLBACK'].includes(sql)) return { rowCount:null,rows:[] };
      if (sql.includes('pg_advisory_xact_lock')) return { rowCount:1,rows:[{}] };
      if (sql.includes('SELECT summary') && sql.includes('FROM rewards_doubleheader_imports')) {
        return storedSummary
          ? { rowCount:1,rows:[{ summary:storedSummary }] }
          : { rowCount:0,rows:[] };
      }
      const common = commonPoolQuery(sql);
      if (common) return common;
      if (sql.includes('SELECT sha256') && sql.includes('FROM rewards_imports')) {
        return { rowCount:0,rows:[] };
      }
      if (sql.includes('INSERT INTO rewards_imports')) {
        importSequence += 1;
        return { rowCount:1,rows:[{ id:`import-${importSequence}` }] };
      }
      if (sql.includes('INSERT INTO rewards_attendance')) {
        attendanceInserts += 1;
        return { rowCount:1,rows:[{ id:`attendance-${attendanceInserts}` }] };
      }
      if (sql.includes('UPDATE rewards_games')) return { rowCount:1,rows:[] };
      if (sql.includes('UPDATE rewards_imports SET summary')) return { rowCount:1,rows:[] };
      if (sql.includes('INSERT INTO rewards_doubleheader_imports')) {
        batchInserts += 1;
        storedSummary = JSON.parse(params[6]);
        return { rowCount:1,rows:[{ id:'doubleheader-batch-1' }] };
      }
      if (sql.includes('INSERT INTO rewards_audit')) return { rowCount:1,rows:[] };
      throw new Error(`Consulta inesperada: ${sql}`);
    },
    release() {}
  };
  const pool = {
    async query(sql) {
      const response = commonPoolQuery(sql);
      if (response) return response;
      throw new Error(`Consulta inesperada: ${sql}`);
    },
    async connect() { return client; }
  };
  const base = await listen(createApp({ pool,config }),t);
  const files = await fixtureFiles();

  const firstResponse = await fetch(requestUrl(base,'confirm','closed'),{
    method:'POST',headers:authHeaders,body:formData(files)
  });
  const firstBody = await firstResponse.json();
  assert.equal(firstResponse.status,201,JSON.stringify(firstBody));
  assert.equal(firstBody.summary.totalAttendance,7);
  assert.equal(firstBody.summary.firstGame.inserted,3);
  assert.equal(firstBody.summary.secondGame.inserted,4);
  assert.equal(firstBody.summary.alreadyConfirmed,false);
  assert.equal(attendanceInserts,7);
  assert.equal(importSequence,2);
  assert.equal(batchInserts,1);

  const retryResponse = await fetch(requestUrl(base,'confirm','closed'),{
    method:'POST',headers:authHeaders,body:formData(files)
  });
  assert.equal(retryResponse.status,200);
  const retryBody = await retryResponse.json();
  assert.equal(retryBody.batchKey,firstBody.batchKey);
  assert.equal(retryBody.summary.alreadyConfirmed,true);
  assert.equal(attendanceInserts,7);
  assert.equal(importSequence,2);
  assert.equal(batchInserts,1);
  assert.equal(transactionQueries.filter((call) => call.sql === 'COMMIT').length,2);
  assert.equal(transactionQueries.some((call) => call.sql === 'ROLLBACK'),false);
});

test('un escaneo directo posterior promueve una asistencia inferida sin mover su hora original',async(t) => {
  const transactionQueries = [];
  const client = {
    async query(sql,params=[]) {
      transactionQueries.push({ sql,params });
      if (['BEGIN','COMMIT','ROLLBACK'].includes(sql)) return { rowCount:null,rows:[] };
      if (sql.includes('SELECT actual_played_on::text played_on')) {
        return { rowCount:1,rows:[{ played_on:'2026-11-29' }] };
      }
      if (sql.includes('INSERT INTO rewards_imports')) {
        return { rowCount:1,rows:[{ id:'direct-import' }] };
      }
      if (sql.includes('INSERT INTO rewards_attendance')) return { rowCount:0,rows:[] };
      if (sql.includes("SET attendance_basis='scan'")) {
        return { rowCount:1,rows:[{ id:'existing-inferred-attendance' }] };
      }
      if (sql.includes('SET scanned_at=$3')) return { rowCount:0,rows:[] };
      if (sql.includes('UPDATE rewards_games')) return { rowCount:1,rows:[] };
      if (sql.includes('UPDATE rewards_imports SET summary')) return { rowCount:1,rows:[] };
      if (sql.includes('INSERT INTO rewards_audit')) return { rowCount:1,rows:[] };
      throw new Error(`Consulta inesperada: ${sql}`);
    },
    release() {}
  };
  const pool = {
    async query(sql) {
      const common = commonPoolQuery(sql);
      if (common) return common;
      if (sql.includes('SELECT actual_played_on::text played_on')) {
        return { rowCount:1,rows:[{ played_on:'2026-11-29' }] };
      }
      throw new Error(`Consulta inesperada: ${sql}`);
    },
    async connect() { return client; }
  };
  const base = await listen(createApp({ pool,config }),t);
  const body = await accessWorkbook([
    accessRow({ scannedAt:'29/11/26 18:00',order:'100',seat:'A-1',barcode:'direct-a' })
  ]);
  const response = await fetch(`${base}/api/admin/imports/confirm?kind=access&gameId=${SECOND_GAME_ID}&reportStatus=closed`,{
    method:'POST',
    headers:{ ...authHeaders,'content-type':'application/octet-stream' },
    body
  });

  const payload = await response.json();
  assert.equal(response.status,201,JSON.stringify(payload));
  assert.equal(payload.summary.inserted,0);
  assert.equal(payload.summary.inferencePromoted,1);
  assert.equal(payload.summary.earlierScanUpdated,0);
  const promotion = transactionQueries.find((call) => call.sql.includes("SET attendance_basis='scan'"));
  assert.ok(promotion);
  assert.deepEqual(JSON.parse(promotion.params[2]),{
    directEvidence:{
      importId:'direct-import',
      scannedAt:'2026-11-29T18:00:00-06:00',
      mode:'standard_import'
    }
  });
  const earlier = transactionQueries.find((call) => call.sql.includes('SET scanned_at=$3'));
  assert.ok(earlier);
  assert.equal(earlier.params[2],'2026-11-29T18:00:00-06:00');
});
