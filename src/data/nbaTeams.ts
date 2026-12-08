import type { TeamInfo } from '../types/nba';

export const NBA_TEAMS: Record<string, TeamInfo> = {
  ATL: { tricode: 'ATL', city: 'Atlanta', name: 'Hawks', conference: 'East', division: 'Southeast', primaryColor: '#E03A3E', secondaryColor: '#C1D32F', wins: 13, losses: 11 },
  BOS: { tricode: 'BOS', city: 'Boston', name: 'Celtics', conference: 'East', division: 'Atlantic', primaryColor: '#007A33', secondaryColor: '#BA9653', wins: 19, losses: 5 },
  BKN: { tricode: 'BKN', city: 'Brooklyn', name: 'Nets', conference: 'East', division: 'Atlantic', primaryColor: '#334155', secondaryColor: '#E2E8F0', wins: 10, losses: 14 },
  CHA: { tricode: 'CHA', city: 'Charlotte', name: 'Hornets', conference: 'East', division: 'Southeast', primaryColor: '#00788C', secondaryColor: '#1D1160', wins: 9, losses: 15 },
  CHI: { tricode: 'CHI', city: 'Chicago', name: 'Bulls', conference: 'East', division: 'Central', primaryColor: '#CE1141', secondaryColor: '#111827', wins: 11, losses: 13 },
  CLE: { tricode: 'CLE', city: 'Cleveland', name: 'Cavaliers', conference: 'East', division: 'Central', primaryColor: '#860038', secondaryColor: '#FDBB30', wins: 20, losses: 4 },
  DAL: { tricode: 'DAL', city: 'Dallas', name: 'Mavericks', conference: 'West', division: 'Southwest', primaryColor: '#00538C', secondaryColor: '#B8C4CA', wins: 16, losses: 8 },
  DEN: { tricode: 'DEN', city: 'Denver', name: 'Nuggets', conference: 'West', division: 'Northwest', primaryColor: '#0E2240', secondaryColor: '#FEC524', wins: 16, losses: 7 },
  DET: { tricode: 'DET', city: 'Detroit', name: 'Pistons', conference: 'East', division: 'Central', primaryColor: '#C8102E', secondaryColor: '#1D42BA', wins: 12, losses: 12 },
  GSW: { tricode: 'GSW', city: 'Golden State', name: 'Warriors', conference: 'West', division: 'Pacific', primaryColor: '#1D428A', secondaryColor: '#FFC72C', wins: 15, losses: 9 },
  HOU: { tricode: 'HOU', city: 'Houston', name: 'Rockets', conference: 'West', division: 'Southwest', primaryColor: '#CE1141', secondaryColor: '#0B0F14', wins: 16, losses: 8 },
  IND: { tricode: 'IND', city: 'Indiana', name: 'Pacers', conference: 'East', division: 'Central', primaryColor: '#002D62', secondaryColor: '#FDBB30', wins: 13, losses: 11 },
  LAC: { tricode: 'LAC', city: 'LA', name: 'Clippers', conference: 'West', division: 'Pacific', primaryColor: '#C8102E', secondaryColor: '#1D428A', wins: 14, losses: 10 },
  LAL: { tricode: 'LAL', city: 'Los Angeles', name: 'Lakers', conference: 'West', division: 'Pacific', primaryColor: '#552583', secondaryColor: '#FDB927', wins: 15, losses: 9 },
  MEM: { tricode: 'MEM', city: 'Memphis', name: 'Grizzlies', conference: 'West', division: 'Southwest', primaryColor: '#5D76A9', secondaryColor: '#12173F', wins: 16, losses: 8 },
  MIA: { tricode: 'MIA', city: 'Miami', name: 'Heat', conference: 'East', division: 'Southeast', primaryColor: '#98002E', secondaryColor: '#F9A01B', wins: 13, losses: 10 },
  MIL: { tricode: 'MIL', city: 'Milwaukee', name: 'Bucks', conference: 'East', division: 'Central', primaryColor: '#00471B', secondaryColor: '#EEE1C6', wins: 15, losses: 9 },
  MIN: { tricode: 'MIN', city: 'Minnesota', name: 'Timberwolves', conference: 'West', division: 'Northwest', primaryColor: '#0C2340', secondaryColor: '#78BE20', wins: 15, losses: 9 },
  NOP: { tricode: 'NOP', city: 'New Orleans', name: 'Pelicans', conference: 'West', division: 'Southwest', primaryColor: '#0C2340', secondaryColor: '#C8102E', wins: 9, losses: 15 },
  NYK: { tricode: 'NYK', city: 'New York', name: 'Knicks', conference: 'East', division: 'Atlantic', primaryColor: '#006BB6', secondaryColor: '#F58426', wins: 16, losses: 8 },
  OKC: { tricode: 'OKC', city: 'Oklahoma City', name: 'Thunder', conference: 'West', division: 'Northwest', primaryColor: '#007AC1', secondaryColor: '#EF3B24', wins: 20, losses: 4 },
  ORL: { tricode: 'ORL', city: 'Orlando', name: 'Magic', conference: 'East', division: 'Southeast', primaryColor: '#0077C0', secondaryColor: '#C4CED4', wins: 16, losses: 8 },
  PHI: { tricode: 'PHI', city: 'Philadelphia', name: '76ers', conference: 'East', division: 'Atlantic', primaryColor: '#006BB6', secondaryColor: '#ED174C', wins: 12, losses: 11 },
  PHX: { tricode: 'PHX', city: 'Phoenix', name: 'Suns', conference: 'West', division: 'Pacific', primaryColor: '#1D1160', secondaryColor: '#E56020', wins: 14, losses: 10 },
  POR: { tricode: 'POR', city: 'Portland', name: 'Trail Blazers', conference: 'West', division: 'Northwest', primaryColor: '#E03A3E', secondaryColor: '#111827', wins: 9, losses: 15 },
  SAC: { tricode: 'SAC', city: 'Sacramento', name: 'Kings', conference: 'West', division: 'Pacific', primaryColor: '#5A2D81', secondaryColor: '#63727A', wins: 13, losses: 11 },
  SAS: { tricode: 'SAS', city: 'San Antonio', name: 'Spurs', conference: 'West', division: 'Southwest', primaryColor: '#475569', secondaryColor: '#CBD5E1', wins: 14, losses: 10 },
  TOR: { tricode: 'TOR', city: 'Toronto', name: 'Raptors', conference: 'East', division: 'Atlantic', primaryColor: '#CE1141', secondaryColor: '#111827', wins: 10, losses: 14 },
  UTA: { tricode: 'UTA', city: 'Utah', name: 'Jazz', conference: 'West', division: 'Northwest', primaryColor: '#1E293B', secondaryColor: '#F9A01B', wins: 8, losses: 16 },
  WAS: { tricode: 'WAS', city: 'Washington', name: 'Wizards', conference: 'East', division: 'Southeast', primaryColor: '#002B5C', secondaryColor: '#E31837', wins: 7, losses: 17 },
};

export const NBA_TEAM_LIST: TeamInfo[] = Object.values(NBA_TEAMS).sort((a, b) =>
  a.city.localeCompare(b.city)
);
