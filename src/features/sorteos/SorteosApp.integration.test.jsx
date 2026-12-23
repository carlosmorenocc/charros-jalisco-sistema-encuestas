import React from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import SorteosApp from './SorteosApp'
import { secureRandomIndex } from './lib/secureRandom'

vi.mock('./lib/secureRandom', () => ({
  secureRandomIndex: vi.fn(() => 1)
}))

vi.mock('./lib/audit', async () => {
  const actual = await vi.importActual('./lib/audit')

  return {
    ...actual,
    hashRoster: vi.fn(async () => 'integration-test-roster-hash')
  }
})

describe('SorteosApp: flujo de sorteo y restablecimiento', () => {
  const originalMatchMedia = window.matchMedia

  beforeEach(() => {
    secureRandomIndex.mockClear()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      }))
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia
    })
  })

  it('muestra nombre y correo del ganador y permite restablecer la base completa', async () => {
    const csv = [
      'id_participante,nombre,correo',
      'P-001,Ana Gómez,ana@example.com',
      'P-002,Bruno López,bruno@example.com',
      'P-003,Carla Ruiz,carla@example.com'
    ].join('\n')
    const file = new File([csv], 'participantes-prueba.csv', { type: 'text/csv' })
    Object.defineProperty(file, 'text', {
      value: vi.fn().mockResolvedValue(csv)
    })

    const { container } = render(<SorteosApp />)
    const fileInput = container.querySelector('input[type="file"]')
    const stage = screen.getByRole('region', { name: 'Escenario del sorteo' })

    expect(within(stage).getByText('Participantes').previousElementSibling)
      .toHaveTextContent('0')
    expect(within(stage).queryByText('Participantes verificados')).not.toBeInTheDocument()
    expect(within(stage).queryByText('Continúan elegibles')).not.toBeInTheDocument()
    expect(within(stage).queryByText('ESPERANDO BASE')).not.toBeInTheDocument()

    fireEvent.change(fileInput, { target: { files: [file] } })

    expect(await screen.findByText('participantes-prueba.csv')).toBeInTheDocument()
    expect(within(stage).getByText('Participantes').previousElementSibling)
      .toHaveTextContent('3')
    expect(within(stage).queryByText('BASE VERIFICADA')).not.toBeInTheDocument()
    expect(within(stage).queryByText('Ana Gómez')).not.toBeInTheDocument()

    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar sorteo aleatorio' }))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })

    const winnerDialog = screen.getByRole('dialog', { name: /Bruno/ })
    expect(winnerDialog).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Bruno López' })).toBeInTheDocument()
    expect(screen.getByText('bruno@example.com')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Continuar con el siguiente' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(stage).getByText('Participantes').previousElementSibling)
      .toHaveTextContent('3')
    expect(screen.getByRole('heading', { name: 'Resultados' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Restablecer participantes' }))

    expect(within(stage).getByText('Participantes').previousElementSibling)
      .toHaveTextContent('3')
    expect(screen.queryByRole('heading', { name: 'Resultados' })).not.toBeInTheDocument()
    expect(screen.getByText('participantes-prueba.csv')).toBeInTheDocument()
  })

  it('presenta reconocimientos en orden sin azar y excluye coincidencias del sorteo posterior', async () => {
    const participantsCsv = [
      'id_participante,nombre,correo',
      'P-001,Ana Gomez,ana@example.com',
      'P-002,Bruno Lopez,bruno@example.com',
      'P-003,Carla Ruiz,carla@example.com'
    ].join('\n')
    const recognitionsCsv = [
      'id_participante,nombre,correo',
      'R-001,Bruno Lopez,bruno@example.com',
      'R-002,Persona invitada,invitada@example.com'
    ].join('\n')
    const participantsFile = new File(
      [participantsCsv],
      'participantes-prueba.csv',
      { type: 'text/csv' }
    )
    const recognitionsFile = new File(
      [recognitionsCsv],
      'reconocimientos-prueba.csv',
      { type: 'text/csv' }
    )
    Object.defineProperty(participantsFile, 'text', {
      value: vi.fn().mockResolvedValue(participantsCsv)
    })
    Object.defineProperty(recognitionsFile, 'text', {
      value: vi.fn().mockResolvedValue(recognitionsCsv)
    })

    const { container } = render(<SorteosApp />)
    const [participantInput, recognitionInput] = container.querySelectorAll('input[type="file"]')
    const stage = screen.getByRole('region', { name: 'Escenario del sorteo' })

    fireEvent.change(participantInput, { target: { files: [participantsFile] } })
    expect(await screen.findByText('participantes-prueba.csv')).toBeInTheDocument()
    fireEvent.change(recognitionInput, { target: { files: [recognitionsFile] } })
    expect(await screen.findByText('reconocimientos-prueba.csv')).toBeInTheDocument()
    expect(within(stage).getByText('Participantes').previousElementSibling)
      .toHaveTextContent('3')

    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', {
      name: 'Presentar siguiente reconocimiento (2)'
    }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })

    let resultDialog = screen.getByRole('dialog', { name: /Bruno/ })
    expect(within(resultDialog).getByText(/Reconocimiento por participaci.n/))
      .toBeInTheDocument()
    expect(within(resultDialog).getByText('Reconocimiento especial'))
      .toBeInTheDocument()
    expect(within(resultDialog).queryByText(/Reconocimiento #/))
      .not.toBeInTheDocument()
    expect(within(resultDialog).queryByText(/Selecci.n administrativa . No aleatoria/))
      .not.toBeInTheDocument()
    expect(within(resultDialog).queryByText(/ganador/i)).not.toBeInTheDocument()
    expect(secureRandomIndex).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', {
      name: 'Continuar con el siguiente reconocimiento'
    }))
    fireEvent.click(screen.getByRole('button', {
      name: 'Presentar siguiente reconocimiento (1)'
    }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })

    resultDialog = screen.getByRole('dialog', { name: /Persona invitada/ })
    expect(resultDialog).toBeInTheDocument()
    expect(secureRandomIndex).not.toHaveBeenCalled()
    expect(within(stage).getByText('Participantes').previousElementSibling)
      .toHaveTextContent('3')

    fireEvent.click(screen.getByRole('button', { name: 'Continuar con el siguiente' }))
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar sorteo aleatorio' }))
    expect(secureRandomIndex).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/Sorteo en curso/)).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })

    resultDialog = screen.getByRole('dialog', { name: /Carla Ruiz/ })
    expect(within(resultDialog).getByText(/Tenemos ganador/)).toBeInTheDocument()
    expect(within(resultDialog).getByText('Reconocimiento especial'))
      .toBeInTheDocument()
    expect(within(resultDialog).queryByText(/Sorteo #/)).not.toBeInTheDocument()
    expect(within(resultDialog).queryByText(/Selecci.n aleatoria verificada/))
      .not.toBeInTheDocument()
  })
})
