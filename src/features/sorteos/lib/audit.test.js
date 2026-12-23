import {
  createDrawRecord,
  exportWinnerHistoryCsv,
  hashRoster,
  SELECTION_METHODS
} from './audit'

describe('audit helpers', () => {
  it('genera una huella SHA-256 estable para el padrón', async () => {
    const participants = [
      { id: 'P-1', name: 'Ana', ticket: 'B-1', rowNumber: 2 }
    ]

    const first = await hashRoster(participants)
    const second = await hashRoster(participants)

    expect(first).toBe(second)
    expect(first).toMatch(/^[a-f0-9]{64}$/)
  })

  it('incluye el correo normalizado en la huella del padron', async () => {
    const base = [{ id: 'P-1', name: 'Ana', email: 'ANA@example.com' }]
    const same = [{ id: 'P-1', name: 'Ana', email: ' ana@example.com ' }]
    const changed = [{ id: 'P-1', name: 'Ana', email: 'otra@example.com' }]

    expect(await hashRoster(base)).toBe(await hashRoster(same))
    expect(await hashRoster(base)).not.toBe(await hashRoster(changed))
  })

  it('crea un registro sin datos de contacto', () => {
    const record = createDrawRecord({
      winner: { id: 'P-1', name: 'Ana', ticket: 'B-1', rowNumber: 2 },
      rosterHash: 'abc',
      participantCount: 500,
      prize: 'Jersey oficial',
      drawNumber: 1,
      drawnAt: '2026-07-23T18:00:00.000Z'
    })

    expect(record.winner.name).toBe('Ana')
    expect(record.selectionMethod).toBe(SELECTION_METHODS.secureRandom)
    expect(record).not.toHaveProperty('email')
    expect(record).not.toHaveProperty('telefono')
  })

  it('registra un reconocimiento administrativo sin presentarlo como aleatorio', () => {
    const record = createDrawRecord({
      winner: { id: 'R-1', name: 'Ana', ticket: '', rowNumber: 2 },
      rosterHash: 'abc',
      participantCount: 61,
      prize: 'Reconocimiento especial',
      drawNumber: 1,
      selectionMethod: SELECTION_METHODS.administrativeRecognition,
      rosterParticipantId: 'P-12',
      recognitionRosterHash: 'recognitions-abc',
      drawnAt: '2026-12-22T18:00:00.000Z'
    })

    expect(record.selectionMethod).toBe('administrative-recognition')
    expect(record.rosterParticipantId).toBe('P-12')
    expect(record.recognitionRosterHash).toBe('recognitions-abc')
    expect(exportWinnerHistoryCsv([record])).toContain('administrative-recognition')
  })

  it('rechaza métodos de selección desconocidos', () => {
    expect(() => createDrawRecord({
      winner: { id: 'P-1', name: 'Ana' },
      rosterHash: 'abc',
      participantCount: 1,
      prize: 'Premio',
      drawNumber: 1,
      selectionMethod: 'hidden-preselection'
    })).toThrow('método de selección')
  })

  it('neutraliza fórmulas al exportar CSV', () => {
    const csv = exportWinnerHistoryCsv([
      createDrawRecord({
        winner: { id: '=CMD()', name: '+Nombre', ticket: '@Boleto', rowNumber: 2 },
        rosterHash: 'abc',
        participantCount: 500,
        prize: '-Premio',
        drawNumber: 1,
        drawnAt: '2026-07-23T18:00:00.000Z'
      })
    ])

    expect(csv).toContain(`"'+Nombre"`)
    expect(csv).toContain(`"'=CMD()"`)
    expect(csv).toContain(`"'@Boleto"`)
  })
})
