export interface ImportedProp {
  player: string;
  team: string;
  league: string;
  position: string;
  propType: string;
  sportsbookLine: number;
  sportsbook: string;
  odds: string;
  gameTime: string;
  workloadScore: number;
  recentProdScore: number;
  matchupScore: number;
  marketScore: number;
}

const normalizeHeader = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]/g, '');

const splitDelimitedLine = (line: string, delimiter: string) => {
  const values: string[] = [];
  let current = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];

    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      values.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }

  values.push(current.trim());
  return values;
};

const splitRows = (text: string) =>
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((row) => row.trim())
    .filter(Boolean);

const getDelimiter = (sampleRow: string) => {
  if (sampleRow.includes('\t')) return '\t';
  if (sampleRow.includes('|')) return '|';
  if (sampleRow.includes(',')) return ',';
  return null;
};

const headerAliases: Record<keyof ImportedProp, string[]> = {
  player: ['player', 'playername', 'name', 'athlete'],
  team: ['team', 'teamname', 'club'],
  league: ['league', 'sport', 'conference'],
  position: ['position', 'pos'],
  propType: ['proptype', 'prop', 'market', 'bet', 'category'],
  sportsbookLine: ['sportsbookline', 'line', 'exactline', 'total', 'value'],
  sportsbook: ['sportsbook', 'book', 'source'],
  odds: ['odds', 'price', 'americanodds'],
  gameTime: ['gametime', 'kickoff', 'kickofftime', 'datetime', 'date'],
  workloadScore: ['workloadscore', 'workload'],
  recentProdScore: ['recentprodscore', 'recentproduction', 'recent'],
  matchupScore: ['matchupscore', 'matchup'],
  marketScore: ['marketscore', 'market'],
};

const findHeaderIndex = (
  headers: string[],
  keys: (keyof ImportedProp)[]
) => {
  for (const key of keys) {
    const index = headers.findIndex((header) =>
      headerAliases[key].includes(normalizeHeader(header))
    );
    if (index >= 0) return index;
  }
  return -1;
};

const parseNumber = (value: string, fallback: number) => {
  const parsed = Number(value.replace(/,/g, '').replace(/[^\d.+-]/g, ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const parseImportedProps = (text: string): ImportedProp[] => {
  const rows = splitRows(text);
  if (rows.length === 0) return [];

  const delimiter = getDelimiter(rows[0]);
  if (!delimiter) return [];

  const parsedRows = rows.map((row) => splitDelimitedLine(row, delimiter));
  const headers = parsedRows[0].map(normalizeHeader);
  const hasHeaders = findHeaderIndex(headers, ['player', 'sportsbookLine']) >= 0
    && findHeaderIndex(headers, ['player']) >= 0;
  const dataRows = hasHeaders ? parsedRows.slice(1) : parsedRows;

  const indexes = hasHeaders
    ? {
        player: findHeaderIndex(headers, ['player']),
        team: findHeaderIndex(headers, ['team']),
        league: findHeaderIndex(headers, ['league']),
        position: findHeaderIndex(headers, ['position']),
        propType: findHeaderIndex(headers, ['propType']),
        sportsbookLine: findHeaderIndex(headers, ['sportsbookLine']),
        sportsbook: findHeaderIndex(headers, ['sportsbook']),
        odds: findHeaderIndex(headers, ['odds']),
        gameTime: findHeaderIndex(headers, ['gameTime']),
      }
    : {
        player: 0,
        team: 1,
        league: 2,
        position: 3,
        propType: 4,
        sportsbookLine: 5,
        sportsbook: 6,
        odds: 7,
        gameTime: 8,
      };

  return dataRows.flatMap((values) => {
    const player = values[indexes.player]?.trim();
    const lineValue = values[indexes.sportsbookLine]?.trim();
    const line = lineValue ? parseNumber(lineValue, Number.NaN) : Number.NaN;

    if (!player || !Number.isFinite(line)) return [];

    return [{
      player,
      team: indexes.team >= 0 ? values[indexes.team]?.trim() || 'TBD' : 'TBD',
      league: (indexes.league >= 0 ? values[indexes.league]?.trim() : '') || 'NCAA',
      position: (indexes.position >= 0 ? values[indexes.position]?.trim() : '') || 'ATH',
      propType: (indexes.propType >= 0 ? values[indexes.propType]?.trim() : '') || 'Other',
      sportsbookLine: line,
      sportsbook: (indexes.sportsbook >= 0 ? values[indexes.sportsbook]?.trim() : '') || 'FanDuel',
      odds: (indexes.odds >= 0 ? values[indexes.odds]?.trim() : '') || '-110',
      gameTime: (indexes.gameTime >= 0 ? values[indexes.gameTime]?.trim() : '') || '',
      workloadScore: 85,
      recentProdScore: 85,
      matchupScore: 80,
      marketScore: 80,
    }];
  });
};
