const ADDRESS_STORAGE_KEY = 'shabab_address_suggestions';
const MAX_STORED_ADDRESSES = 100;

export function collectUniqueSuggestions(...lists) {
  const seen = new Map();
  lists.forEach((list) => {
    if (!Array.isArray(list)) return;
    list.forEach((raw) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, clean);
      }
    });
  });
  return [...seen.values()];
}

export function getStoredAddresses() {
  try {
    const raw = localStorage.getItem(ADDRESS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string' && item.trim()) : [];
  } catch {
    return [];
  }
}

export function recordAddressSuggestion(address) {
  const clean = String(address || '').trim();
  if (!clean) return;
  try {
    const existing = getStoredAddresses();
    const key = clean.toLowerCase();
    const next = [clean, ...existing.filter((item) => item.trim().toLowerCase() !== key)].slice(
      0,
      MAX_STORED_ADDRESSES
    );
    localStorage.setItem(ADDRESS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors (e.g., private browsing quota)
  }
}

export function filterSuggestions(suggestions = [], query = '', limit = 8) {
  const unique = collectUniqueSuggestions(suggestions);
  const trimmedQuery = String(query || '').trim().toLowerCase();
  if (!trimmedQuery) {
    return unique.slice(0, limit);
  }

  const prefixMatches = [];
  const substringMatches = [];
  let hasExactMatch = false;

  unique.forEach((item) => {
    const lower = item.toLowerCase();
    if (lower === trimmedQuery) {
      hasExactMatch = true;
      return;
    }
    if (lower.startsWith(trimmedQuery)) {
      prefixMatches.push(item);
    } else if (lower.includes(trimmedQuery)) {
      substringMatches.push(item);
    }
  });

  const combined = [...prefixMatches, ...substringMatches];
  if (hasExactMatch && combined.length === 0) {
    return [];
  }
  return combined.slice(0, limit);
}
