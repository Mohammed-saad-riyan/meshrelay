// Content filter for blocking explicit/inappropriate words

const BLOCKED_WORDS = [
  // Explicit content
  'sex', 'porn', 'xxx', 'nude', 'naked', 'fuck', 'shit', 'ass',
  'dick', 'cock', 'pussy', 'boob', 'tit', 'penis', 'vagina',
  // Abuse/violence
  'abuse', 'rape', 'kill', 'murder', 'suicide', 'terrorist',
  'bomb', 'attack', 'threat', 'violence', 'assault',
  // Hate speech
  'nigger', 'faggot', 'retard', 'nazi', 'hitler',
  // Scams
  'scam', 'phishing', 'hack', 'password', 'credit card',
]

// Create regex patterns that match whole words (case insensitive)
const BLOCKED_PATTERNS = BLOCKED_WORDS.map(word =>
  new RegExp(`\\b${word}\\b`, 'gi')
)

export interface ContentFilterResult {
  isClean: boolean
  blockedWords: string[]
  sanitizedContent: string
}

/**
 * Check if content contains blocked words
 */
export function filterContent(content: string): ContentFilterResult {
  const blockedWordsFound: string[] = []
  let sanitizedContent = content

  for (let i = 0; i < BLOCKED_WORDS.length; i++) {
    const pattern = BLOCKED_PATTERNS[i]
    const matches = content.match(pattern)

    if (matches) {
      blockedWordsFound.push(...matches.map(m => m.toLowerCase()))
      // Replace with asterisks
      sanitizedContent = sanitizedContent.replace(pattern, (match) =>
        '*'.repeat(match.length)
      )
    }
  }

  return {
    isClean: blockedWordsFound.length === 0,
    blockedWords: [...new Set(blockedWordsFound)], // Remove duplicates
    sanitizedContent
  }
}

/**
 * Quick check if content is clean (no blocked words)
 */
export function isContentClean(content: string): boolean {
  return filterContent(content).isClean
}

/**
 * Get list of blocked words found in content
 */
export function getBlockedWords(content: string): string[] {
  return filterContent(content).blockedWords
}
