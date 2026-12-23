function normalizeIdentity(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('es-MX')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function recognitionKey(recognition) {
  const email = normalizeIdentity(recognition.email)
  if (email) return `email:${email}`

  const rawId = normalizeIdentity(recognition.id)
  const id = /^fila-\d+$/.test(rawId) ? '' : rawId
  if (id) return `id:${id}`

  return `name:${normalizeIdentity(recognition.name)}`
}

export function resolveRecognitions(recognitions, participants) {
  const participantByEmail = new Map()
  const participantById = new Map()
  const participantByName = new Map()

  for (const participant of participants) {
    const email = normalizeIdentity(participant.email)
    const id = normalizeIdentity(participant.id)
    const name = normalizeIdentity(participant.name)

    if (email) {
      const matches = participantByEmail.get(email) || []
      matches.push(participant)
      participantByEmail.set(email, matches)
    }
    if (id && !participantById.has(id)) participantById.set(id, participant)
    if (name) {
      const matches = participantByName.get(name) || []
      matches.push(participant)
      participantByName.set(name, matches)
    }
  }

  const seen = new Set()
  const seenRosterParticipants = new Set()
  const resolved = []

  for (const recognition of recognitions) {
    const key = recognitionKey(recognition)
    if (seen.has(key)) continue
    seen.add(key)

    const email = normalizeIdentity(recognition.email)
    const rawId = normalizeIdentity(recognition.id)
    const id = /^fila-\d+$/.test(rawId) ? '' : rawId
    const name = normalizeIdentity(recognition.name)
    let rosterParticipant = null
    let matchBasis = 'outside-roster'

    // Use only the strongest supplied identifier. A mistyped email must not
    // silently fall back to a coincidental name match.
    if (email) {
      const emailMatches = participantByEmail.get(email) || []
      if (emailMatches.length === 1) {
        rosterParticipant = emailMatches[0]
        matchBasis = 'email'
      } else if (emailMatches.length > 1) {
        matchBasis = 'ambiguous-email'
      }
    } else if (id) {
      rosterParticipant = participantById.get(id) || null
      if (rosterParticipant) matchBasis = 'id'
    } else if (name) {
      const nameMatches = participantByName.get(name) || []
      if (nameMatches.length === 1) {
        rosterParticipant = nameMatches[0]
        matchBasis = 'unique-name'
      } else if (nameMatches.length > 1) {
        matchBasis = 'ambiguous-name'
      }
    }

    if (rosterParticipant && seenRosterParticipants.has(rosterParticipant.id)) continue
    if (rosterParticipant) seenRosterParticipants.add(rosterParticipant.id)

    resolved.push({
      ...recognition,
      rosterParticipantId: rosterParticipant?.id || '',
      isInRoster: Boolean(rosterParticipant),
      matchBasis
    })
  }

  return resolved
}
