import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileDoubleheader } from '../src/doubleheader.js';

function row(programId,scannedAt,barcode=`barcode-${programId}`) {
  return { programId,scannedAt,barcode,segment:'GENERAL' };
}

function result(included) {
  return { included };
}

function byProgram(rows) {
  return new Map(rows.map((item) => [item.programId,item]));
}

test('aplica la regla completa de doble cartelera con corte estricto a las 16:40',() => {
  const reconciled = reconcileDoubleheader({
    firstResult:result([
      // El primer reporte puede contener boletos originalmente fechados para otro día.
      row('program-a','2026-11-28T17:20:00-06:00','first-a'),
      row('program-b','2026-11-29T17:10:00-06:00','first-b')
    ]),
    secondResult:result([
      // El código de barras cambia, pero la identidad sigue siendo el programa/butaca.
      row('program-a','2026-11-29T18:00:00-06:00','second-a'),
      row('program-c','2026-11-29T16:39:59-06:00','second-c'),
      row('program-d','2026-11-29T16:40:00-06:00','second-d'),
      row('program-e','2026-11-29T17:45:00-06:00','second-e')
    ]),
    cutoff:'16:40'
  });

  assert.deepEqual(reconciled.summary,{
    firstReportPrograms:2,
    secondReportPrograms:4,
    overlap:1,
    firstOnly:1,
    secondOnly:3,
    secondOnlyBeforeCutoff:1,
    secondOnlyAtOrAfterCutoff:2,
    firstGameAttendance:3,
    secondGameAttendance:5,
    totalAttendance:8,
    bySegment:{
      firstGame:{ GENERAL:3,PREFERENTE:0,VIP:0 },
      secondGame:{ GENERAL:5,PREFERENTE:0,VIP:0 }
    }
  });
  assert.deepEqual(
    reconciled.assignments.firstGame.map((item) => item.programId),
    ['program-a','program-b','program-c']
  );
  assert.deepEqual(
    reconciled.assignments.secondGame.map((item) => item.programId),
    ['program-a','program-b','program-c','program-d','program-e']
  );

  const firstGame = byProgram(reconciled.assignments.firstGame);
  const secondGame = byProgram(reconciled.assignments.secondGame);
  assert.deepEqual(
    { source:firstGame.get('program-a').source,inferred:firstGame.get('program-a').inferred },
    { source:'first_report',inferred:false }
  );
  assert.deepEqual(
    { source:firstGame.get('program-c').source,inferred:firstGame.get('program-c').inferred },
    { source:'second_report',inferred:true }
  );
  assert.deepEqual(
    { source:secondGame.get('program-a').source,inferred:secondGame.get('program-a').inferred },
    { source:'second_report',inferred:false }
  );
  assert.deepEqual(
    { source:secondGame.get('program-b').source,inferred:secondGame.get('program-b').inferred },
    { source:'first_report',inferred:true }
  );
  assert.deepEqual(
    { source:secondGame.get('program-c').source,inferred:secondGame.get('program-c').inferred },
    { source:'second_report',inferred:true }
  );
  assert.deepEqual(
    { source:secondGame.get('program-d').source,inferred:secondGame.get('program-d').inferred },
    { source:'second_report',inferred:false }
  );
});

test('deduplica cada reporte por programa y usa el escaneo más temprano para aplicar el corte',() => {
  const reconciled = reconcileDoubleheader({
    firstResult:result([
      row('program-a','2026-11-29T15:00:00-06:00','late-first'),
      row('program-a','2026-11-29T14:00:00-06:00','early-first')
    ]),
    secondResult:result([
      row('program-b','2026-11-29T17:00:00-06:00','late-second'),
      row('program-b','2026-11-29T16:20:00-06:00','early-second')
    ])
  });

  assert.equal(reconciled.summary.firstReportPrograms,1);
  assert.equal(reconciled.summary.secondReportPrograms,1);
  assert.equal(reconciled.summary.secondOnlyBeforeCutoff,1);
  assert.equal(reconciled.summary.firstGameAttendance,2);
  assert.equal(reconciled.summary.secondGameAttendance,2);
  assert.equal(byProgram(reconciled.assignments.firstGame).get('program-a').barcode,'early-first');
  assert.equal(byProgram(reconciled.assignments.firstGame).get('program-b').barcode,'early-second');
});

test('es determinista y nunca genera dos asignaciones para el mismo programa y partido',() => {
  const input = {
    firstResult:result([
      row('program-z','2026-11-29T14:00:00-06:00'),
      row('program-a','2026-11-29T14:05:00-06:00')
    ]),
    secondResult:result([
      row('program-z','2026-11-29T17:00:00-06:00'),
      row('program-b','2026-11-29T17:05:00-06:00')
    ])
  };
  const firstRun = reconcileDoubleheader(input);
  const retry = reconcileDoubleheader(input);

  assert.deepEqual(retry,firstRun);
  for (const assignment of Object.values(firstRun.assignments)) {
    assert.equal(new Set(assignment.map((item) => item.programId)).size,assignment.length);
  }
  assert.deepEqual(firstRun.assignments.firstGame.map((item) => item.programId),[
    'program-a','program-z'
  ]);
  assert.deepEqual(firstRun.assignments.secondGame.map((item) => item.programId),[
    'program-a','program-b','program-z'
  ]);
});

test('rechaza cortes inválidos en lugar de clasificar silenciosamente',() => {
  for (const cutoff of ['', '4:40', '16:60', '24:00', null]) {
    assert.throws(() => reconcileDoubleheader({
      firstResult:result([]),secondResult:result([]),cutoff
    }));
  }
});
