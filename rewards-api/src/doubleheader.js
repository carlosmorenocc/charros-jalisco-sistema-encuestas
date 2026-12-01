const CUTOFF_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function cutoffMinutes(value) {
  const cutoff = String(value || '').trim();
  if (!CUTOFF_PATTERN.test(cutoff)) {
    throw new Error('La hora de corte debe usar el formato HH:mm');
  }
  const [hours,minutes] = cutoff.split(':').map(Number);
  return (hours * 60) + minutes;
}

function scanMinutes(scannedAt) {
  const match = String(scannedAt || '').match(/T(\d{2}):(\d{2})(?::\d{2})?(?:[+-]\d{2}:\d{2}|Z)?$/);
  if (!match) throw new Error('El acceso conciliado no contiene una hora v\u00e1lida');
  return (Number(match[1]) * 60) + Number(match[2]);
}

function uniquePrograms(rows) {
  const programs = new Map();
  for (const row of rows || []) {
    if (!row?.programId) throw new Error('El acceso conciliado no contiene un programa');
    const current = programs.get(row.programId);
    if (!current || Date.parse(row.scannedAt) < Date.parse(current.scannedAt)) {
      programs.set(row.programId,row);
    }
  }
  return programs;
}

function assignment(row,source,inferred) {
  return { ...row,source,inferred };
}

function sortedAssignments(rows) {
  return rows.sort((left,right) => String(left.programId).localeCompare(String(right.programId)));
}

function segmentTotals(assignments) {
  const totals = { VIP:0,PREFERENTE:0,GENERAL:0 };
  for (const row of assignments) {
    const segment = String(row.segment || '').toUpperCase();
    if (Object.hasOwn(totals,segment)) totals[segment] += 1;
  }
  return totals;
}

export function reconcileDoubleheader({ firstResult,secondResult,cutoff='16:40' }) {
  if (!firstResult || !secondResult) throw new Error('Se requieren los dos reportes de la doble cartelera');
  const threshold = cutoffMinutes(cutoff);
  const first = uniquePrograms(firstResult.included);
  const second = uniquePrograms(secondResult.included);
  const firstGame = [];
  const secondGame = [];
  let overlap = 0;
  let firstOnly = 0;
  let secondOnlyBeforeCutoff = 0;
  let secondOnlyAtOrAfterCutoff = 0;

  for (const [programId,firstRow] of first) {
    firstGame.push(assignment(firstRow,'first_report',false));
    const secondRow = second.get(programId);
    if (secondRow) {
      overlap += 1;
      secondGame.push(assignment(secondRow,'second_report',false));
    } else {
      firstOnly += 1;
      secondGame.push(assignment(firstRow,'first_report',true));
    }
  }

  for (const [programId,secondRow] of second) {
    if (first.has(programId)) continue;
    if (scanMinutes(secondRow.scannedAt) < threshold) {
      secondOnlyBeforeCutoff += 1;
      firstGame.push(assignment(secondRow,'second_report',true));
      secondGame.push(assignment(secondRow,'second_report',true));
    } else {
      secondOnlyAtOrAfterCutoff += 1;
      secondGame.push(assignment(secondRow,'second_report',false));
    }
  }

  sortedAssignments(firstGame);
  sortedAssignments(secondGame);
  const secondOnly = secondOnlyBeforeCutoff + secondOnlyAtOrAfterCutoff;
  return {
    assignments:{ firstGame,secondGame },
    summary:{
      firstReportPrograms:first.size,
      secondReportPrograms:second.size,
      overlap,
      firstOnly,
      secondOnly,
      secondOnlyBeforeCutoff,
      secondOnlyAtOrAfterCutoff,
      firstGameAttendance:firstGame.length,
      secondGameAttendance:secondGame.length,
      totalAttendance:firstGame.length + secondGame.length,
      bySegment:{
        firstGame:segmentTotals(firstGame),
        secondGame:segmentTotals(secondGame)
      }
    }
  };
}

export function validateDoubleheaderCutoff(value) {
  cutoffMinutes(value);
  return String(value).trim();
}
