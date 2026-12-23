import { resolveRecognitions } from './recognitions'

describe('resolveRecognitions', () => {
  const participants = [
    { id: 'P-001', name: 'Ana Gómez', email: 'ana@example.com' },
    { id: 'P-002', name: 'Luis Pérez', email: 'luis@example.com' }
  ]

  it('vincula por correo aunque el reconocimiento use otro id', () => {
    const [recognition] = resolveRecognitions([
      { id: 'R-01', name: 'Ana Gómez', email: 'ANA@example.com' }
    ], participants)

    expect(recognition).toMatchObject({
      id: 'R-01',
      rosterParticipantId: 'P-001',
      isInRoster: true
    })
  })

  it('admite un reconocimiento que no forma parte del padrón', () => {
    const [recognition] = resolveRecognitions([
      { id: 'R-02', name: 'Persona invitada', email: 'invitada@example.com' }
    ], participants)

    expect(recognition.rosterParticipantId).toBe('')
    expect(recognition.isInRoster).toBe(false)
  })

  it('conserva el orden y elimina reconocimientos duplicados por correo', () => {
    const recognitions = resolveRecognitions([
      { id: 'R-01', name: 'Ana Gómez', email: 'ana@example.com' },
      { id: 'R-99', name: 'Ana G.', email: 'ANA@example.com' },
      { id: 'R-02', name: 'Luis Pérez', email: 'luis@example.com' }
    ], participants)

    expect(recognitions.map(({ id }) => id)).toEqual(['R-01', 'R-02'])
  })

  it('no hace fallback por nombre si se proporcionó un correo desconocido', () => {
    const [recognition] = resolveRecognitions([
      { id: '', name: 'Ana Gómez', email: 'correo-equivocado@example.com' }
    ], participants)

    expect(recognition.isInRoster).toBe(false)
    expect(recognition.matchBasis).toBe('outside-roster')
  })

  it('no vincula por un nombre ambiguo', () => {
    const [recognition] = resolveRecognitions([
      { id: '', name: 'Ana Gómez', email: '' }
    ], [...participants, { id: 'P-003', name: 'Ana Gómez', email: 'otra@example.com' }])

    expect(recognition.isInRoster).toBe(false)
    expect(recognition.matchBasis).toBe('ambiguous-name')
  })

  it('no vincula un correo compartido por varios perfiles', () => {
    const [recognition] = resolveRecognitions([
      { id: 'R-01', name: 'Persona por revisar', email: 'compartido@example.com' }
    ], [
      ...participants,
      { id: 'P-003', name: 'Uno', email: 'compartido@example.com' },
      { id: 'P-004', name: 'Dos', email: 'compartido@example.com' }
    ])

    expect(recognition.isInRoster).toBe(false)
    expect(recognition.matchBasis).toBe('ambiguous-email')
  })

  it('trata el id automatico de fila como ausente y permite nombre univoco', () => {
    const [recognition] = resolveRecognitions([
      { id: 'fila-2', name: 'Luis Perez', email: '' }
    ], participants)

    expect(recognition.rosterParticipantId).toBe('P-002')
    expect(recognition.matchBasis).toBe('unique-name')
  })

  it('elimina dos filas que resuelven a la misma persona del padrón', () => {
    const recognitions = resolveRecognitions([
      { id: 'P-001', name: 'Ana Gómez', email: '' },
      { id: 'R-02', name: 'Ana Gómez', email: 'ana@example.com' }
    ], participants)

    expect(recognitions).toHaveLength(1)
  })
})
