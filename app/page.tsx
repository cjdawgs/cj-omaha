"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { 
  Trophy, Sliders, PlusCircle, BarChart3, CheckCircle2, Calendar, Clock
} from 'lucide-react';
import { getDateInTimeZone, getTodayDateString, getTimeSlotFromDate, TimeSlot } from '@/lib/slates';
import {
  NCAA_MODEL_3_2_VERSION,
  NCAA_MODEL_3_2_WEIGHTS,
  calculateNcaaModel3_2,
} from '@/lib/ncaa-model';
import { parseImportedProps } from '@/lib/slate-import';

interface PropRecord {
  id: number;
  player: string;
  team: string;
  league: string;
  position?: string;
  propType: string;
  sportsbookLine: number;
  sportsbook: string;
  odds?: string;
  direction?: 'over' | 'under';
  source?: string;
  bookmakers_count?: number;
  consensus_line?: number;
  roster_verified?: boolean;
  workloadScore?: number;
  recentProdScore?: number;
  matchupScore?: number;
  marketScore?: number;
  gameTime?: string;
  injuryStatus?: string;
  weatherStatus?: string;
  matchupStatus?: string;
  roleStatus?: string;
}

interface FeedCredits {
  credits_spent: number;
  credits_used: number | null;
  credits_remaining: number | null;
  last_request_credits: number;
  refreshed_at?: string;
}

interface NcaafSyncSummary {
  props_count: number;
  stats_count: number;
  injuries_count: number;
  credits_spent: number;
  credits_remaining: number | null;
  provider_usage: {
    odds: ProviderUsage;
    cfbd: ProviderUsage;
    espn: ProviderUsage;
  };
  warnings: string[];
}

interface ProviderUsage {
  requests: number;
  records: number;
  credits_spent?: number;
  credits_remaining?: number | null;
  frozen: boolean;
}

interface EnrichedNcaafProp {
  record_id: string;
  game_id: string;
  matchup: string;
  commence_time: string;
  bookmaker: string;
  player_name: string;
  player_key: string;
  market: string;
  selection: string;
  line: number | null;
  odds: number | null;
  injury_status: string | null;
  injury_comment: string | null;
  season_stats: Array<{
    category: string;
    stat_type: string;
    stat_value: number;
    season: number;
  }>;
}

const getConfidenceTier = (score: number) => {
  if (score >= 70) return { label: 'Elite', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-emerald-500/10' };
  if (score >= 65) return { label: 'High Confidence', color: 'bg-teal-500/20 text-teal-300 border-teal-500/40' };
  if (score >= 60) return { label: 'Strong', color: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
  if (score >= 55) return { label: 'Watchlist', color: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  return { label: 'Pass', color: 'bg-slate-700/40 text-slate-400 border-slate-600/40' };
};

const calculatePropEdge = (prop: PropRecord) => {
  const recentProd = prop.recentProdScore == null ? undefined : Number(prop.recentProdScore);
  const workload = prop.workloadScore == null ? undefined : Number(prop.workloadScore);
  const matchup = prop.matchupScore == null ? undefined : Number(prop.matchupScore);
  const market = prop.marketScore == null ? undefined : Number(prop.marketScore);
  const line = Number(prop.sportsbookLine);

  return calculateNcaaModel3_2({
    recent3: recentProd,
    roleHealthWorkload: workload,
    opponentDefense: matchup,
    marketLineValue: market,
    exactLineVerified: Boolean(prop.sportsbook && Number.isFinite(line)),
    injuryStatusVerified: prop.injuryStatus !== undefined,
    weatherVerified: prop.weatherStatus !== undefined,
    matchupVerified: prop.matchupStatus !== undefined,
    roleVerified: prop.roster_verified === true || prop.roleStatus !== undefined,
    sportsbookLine: line,
    direction: prop.direction,
  });
};

export default function Home() {
  const [propsData, setPropsData] = useState<PropRecord[]>([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  
  // Slate Control States
  const [leagueFilter, setLeagueFilter] = useState('NCAA');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString());
  const [timeSlotFilter, setTimeSlotFilter] = useState<TimeSlot>('ALL');
  const [topLimit, setTopLimit] = useState<number>(20);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [isSuccessToast, setIsSuccessToast] = useState(false);
  const [clipboardText, setClipboardText] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [slateStatus, setSlateStatus] = useState('');
  const [isLoadingSlate, setIsLoadingSlate] = useState(false);
  const [feedCredits, setFeedCredits] = useState<FeedCredits | null>(null);
  const [ncaafTeamFilter, setNcaafTeamFilter] = useState('');
  const [isSyncingNcaaf, setIsSyncingNcaaf] = useState(false);
  const [ncaafSummary, setNcaafSummary] = useState<NcaafSyncSummary | null>(null);
  const [enrichedProps, setEnrichedProps] = useState<EnrichedNcaafProp[]>([]);
  const [ncaafSearch, setNcaafSearch] = useState('');
  const [freezeOdds, setFreezeOdds] = useState(false);
  const [freezeCfbd, setFreezeCfbd] = useState(false);
  const [freezeEspn, setFreezeEspn] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    player: '',
    team: '',
    league: 'NCAA',
    position: 'QB',
    propType: 'Passing Yds',
    sportsbookLine: '',
    sportsbook: 'FanDuel',
    odds: '-110',
    workloadScore: 85,
    recentProdScore: 85,
    matchupScore: 80,
    marketScore: 80,
    gameTime: ''
  });

  const readClipboard = async () => {
    setImportStatus('');

    if (!navigator.clipboard?.readText) {
      setImportStatus('Automatic clipboard reading is unavailable. Paste directly into this box with Ctrl/Cmd+V.');
      return;
    }

    try {
      const text = await navigator.clipboard.readText();
      setClipboardText(text);
      setImportStatus(text ? 'Clipboard loaded. Review it below, then load or import.' : 'The clipboard is empty.');
    } catch (error) {
      console.error('Unable to read clipboard:', error);
      setImportStatus('Automatic clipboard reading is blocked by the browser. Focus this box and press Ctrl/Cmd+V; no permission prompt is required.');
    }
  };

  const loadImportedProp = () => {
    const imported = parseImportedProps(clipboardText);
    if (imported.length === 0) {
      setImportStatus('No valid prop found. Use tab-, pipe-, or comma-separated columns.');
      return;
    }

    const prop = imported[0];
    setFormData({
      player: prop.player,
      team: prop.team,
      league: prop.league === 'NFL' ? 'NFL' : 'NCAA',
      position: prop.position,
      propType: prop.propType,
      sportsbookLine: String(prop.sportsbookLine),
      sportsbook: prop.sportsbook,
      odds: prop.odds,
      workloadScore: prop.workloadScore,
      recentProdScore: prop.recentProdScore,
      matchupScore: prop.matchupScore,
      marketScore: prop.marketScore,
      gameTime: prop.gameTime,
    });
    setImportStatus(`Loaded ${prop.player} into the form${imported.length > 1 ? ` (${imported.length} rows found)` : ''}.`);
  };

  const importAllProps = async () => {
    const imported = parseImportedProps(clipboardText);
    if (imported.length === 0) {
      setImportStatus('No valid prop rows found. Check the column format and line values.');
      return;
    }

    let importedCount = 0;
    for (const prop of imported) {
      try {
        const res = await fetch('/api/props/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(prop),
        });
        if (res.ok) importedCount += 1;
      } catch (error) {
        console.error('Failed to import prop:', prop.player, error);
      }
    }

    await fetchProps();
    setImportStatus(`Imported ${importedCount} of ${imported.length} prop rows.`);
  };

  const fetchProps = async () => {
    try {
      const res = await fetch('/api/props');
      const data = await res.json();
      if (Array.isArray(data)) {
        setPropsData(data);
      }
    } catch (err) {
      console.error('Failed to fetch live props from database:', err);
    }
  };

  const fetchFeedCredits = async () => {
    try {
      const response = await fetch('/api/slate/status');
      if (!response.ok) return;
      const data = await response.json();
      setFeedCredits(data);
    } catch (error) {
      console.error('Failed to fetch feed credit status:', error);
    }
  };

  const fetchEnrichedNcaafProps = async () => {
    try {
      const response = await fetch('/api/ncaaf/props');
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data)) setEnrichedProps(data);
    } catch (error) {
      console.error('Failed to fetch enriched NCAAF props:', error);
    }
  };

  useEffect(() => {
    void fetchProps();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchFeedCredits();
    void fetchEnrichedNcaafProps();
  }, []);

  const syncNcaafData = async () => {
    setIsSyncingNcaaf(true);
    try {
      const response = await fetch('/api/ncaaf/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teamFilter: ncaafTeamFilter,
          freezeOdds,
          freezeCfbd,
          freezeEspn,
        }),
      });
      const data = await response.json() as NcaafSyncSummary & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'NCAAF data sync failed');
      }
      setNcaafSummary(data);
      await fetchEnrichedNcaafProps();
    } catch (error) {
      setNcaafSummary({
        props_count: 0,
        stats_count: 0,
        injuries_count: 0,
        credits_spent: 0,
        credits_remaining: feedCredits?.credits_remaining ?? null,
        provider_usage: {
          odds: { requests: 0, records: 0, credits_spent: 0, frozen: freezeOdds },
          cfbd: { requests: 0, records: 0, frozen: freezeCfbd },
          espn: { requests: 0, records: 0, frozen: freezeEspn },
        },
        warnings: [error instanceof Error ? error.message : 'NCAAF data sync failed'],
      });
    } finally {
      setIsSyncingNcaaf(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/props/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          sportsbookLine: Number(formData.sportsbookLine),
          workloadScore: Number(formData.workloadScore),
          recentProdScore: Number(formData.recentProdScore),
          matchupScore: Number(formData.matchupScore),
          marketScore: Number(formData.marketScore)
        })
      });

      if (res.ok) {
        setIsSuccessToast(true);
        setTimeout(() => setIsSuccessToast(false), 3000);
        setFormData({
          player: '', team: '', league: 'NCAA', position: 'QB',
          propType: 'Passing Yds', sportsbookLine: '', sportsbook: 'FanDuel',
          odds: '-110', workloadScore: 85, recentProdScore: 85, matchupScore: 80, marketScore: 80, gameTime: ''
        });
        await fetchProps();
      }
    } catch (error) {
      console.error('Error submitting form:', error);
    }
  };

  const evaluatedProps = useMemo(() => {
    return propsData.map((prop) => {
      const calc = calculatePropEdge(prop);
      const isMarketOnly = prop.recentProdScore == null
        && prop.workloadScore == null
        && prop.matchupScore == null;
      return {
        ...prop,
        ...calc,
        direction: prop.direction ?? calc.direction,
        tierInfo: isMarketOnly
          ? { label: 'Market only', color: 'bg-sky-500/10 text-sky-300 border-sky-500/30' }
          : getConfidenceTier(calc.modelScore),
      };
    });
  }, [propsData]);

  const rankedProps = useMemo(() => {
    return evaluatedProps.filter((p) => {
      // 1. Sport Filter Validation
      if (leagueFilter !== 'ALL' && p.league !== leagueFilter) return false;

      // 2. Date Filter Validation
      if (selectedDate && p.gameTime) {
        const propDate = getDateInTimeZone(p.gameTime);
        if (propDate !== selectedDate) return false;
      }

      // 3. Time Slot Filter Validation (Early, Afternoon, Late)
      if (timeSlotFilter !== 'ALL' && p.gameTime) {
        const slot = getTimeSlotFromDate(new Date(p.gameTime));
        if (slot !== timeSlotFilter) return false;
      }

      // 4. Search Query Filter
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        return p.player.toLowerCase().includes(q) || p.team.toLowerCase().includes(q);
      }
      return true;
    }).sort((a, b) => b.modelScore - a.modelScore);
  }, [evaluatedProps, leagueFilter, selectedDate, timeSlotFilter, searchQuery]);

  const filteredProps = useMemo(
    () => rankedProps.slice(0, topLimit),
    [rankedProps, topLimit]
  );

  const filteredEnrichedProps = useMemo(() => {
    const query = ncaafSearch.trim().toLowerCase();
    if (!query) return enrichedProps.slice(0, 500);
    return enrichedProps.filter((prop) =>
      prop.player_name.toLowerCase().includes(query)
      || prop.matchup.toLowerCase().includes(query)
      || prop.market.toLowerCase().includes(query)
      || prop.bookmaker.toLowerCase().includes(query)
      || prop.injury_status?.toLowerCase().includes(query)
    ).slice(0, 500);
  }, [enrichedProps, ncaafSearch]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans antialiased flex flex-col">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3 cursor-pointer" onClick={() => setActiveTab('dashboard')}>
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-cyan-500 p-0.5 shadow-lg shadow-emerald-500/20">
              <div className="w-full h-full bg-slate-950 rounded-[10px] flex items-center justify-center">
                <Trophy className="w-5 h-5 text-emerald-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-bold text-xl tracking-tight text-white">CJ OMAHA</span>
                <span className="text-[10px] uppercase font-bold tracking-widest px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">NCAA MODEL 3.2</span>
              </div>
            </div>
          </div>

          <nav className="flex items-center space-x-1">
            <button onClick={() => setActiveTab('dashboard')} className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-sm font-medium ${activeTab === 'dashboard' ? 'bg-slate-800 text-emerald-400 border border-slate-700' : 'text-slate-400'}`}>
              <BarChart3 className="w-4 h-4" /> <span>Dashboard</span>
            </button>
            <button onClick={() => setActiveTab('admin')} className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-sm font-medium ${activeTab === 'admin' ? 'bg-slate-800 text-emerald-400 border border-slate-700' : 'text-slate-400'}`}>
              <Sliders className="w-4 h-4" /> <span>Model Admin</span>
            </button>
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6">
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <section className="bg-slate-900 border border-emerald-500/20 p-5 rounded-xl space-y-4 shadow-lg shadow-emerald-500/5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-white">NCAAF Data Sync</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Pull live props, CFBD season metrics, and ESPN injuries with one action.
                    Team filters reduce Odds API credit usage.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={ncaafTeamFilter}
                    onChange={(event) => setNcaafTeamFilter(event.target.value)}
                    placeholder="Optional teams: Liberty, Utah"
                    className="w-64 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                    aria-label="Teams to sync"
                  />
                  <button
                    type="button"
                    disabled={isSyncingNcaaf}
                    onClick={syncNcaafData}
                    className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 disabled:cursor-wait text-slate-950 font-bold px-4 py-2 rounded-lg text-xs"
                  >
                    {isSyncingNcaaf ? 'Syncing NCAAF data…' : 'Sync NCAAF Data'}
                  </button>
                  <a
                    href="/api/ncaaf/export"
                    className="bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold px-4 py-2 rounded-lg text-xs border border-slate-700"
                  >
                    Download CSV
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-100">Odds API</div>
                    <div className="text-slate-400 mt-1">
                      {ncaafSummary?.provider_usage.odds
                        ? `${ncaafSummary.provider_usage.odds.requests} requests · ${ncaafSummary.provider_usage.odds.records} rows · ${ncaafSummary.provider_usage.odds.credits_spent ?? 0} credits · ${ncaafSummary.provider_usage.odds.credits_remaining ?? '—'} remaining`
                        : `${feedCredits?.credits_used ?? '—'} used · ${feedCredits?.credits_remaining ?? '—'} remaining`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFreezeOdds((value) => !value)}
                    className={`px-3 py-1.5 rounded-lg font-bold ${freezeOdds ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}
                  >
                    {freezeOdds ? 'Unfreeze' : 'Freeze'}
                  </button>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-100">College Football Data API</div>
                    <div className="text-slate-400 mt-1">
                      {ncaafSummary?.provider_usage.cfbd
                        ? `${ncaafSummary.provider_usage.cfbd.requests} requests · ${ncaafSummary.provider_usage.cfbd.records} stat rows`
                        : 'Not pulled this session'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFreezeCfbd((value) => !value)}
                    className={`px-3 py-1.5 rounded-lg font-bold ${freezeCfbd ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}
                  >
                    {freezeCfbd ? 'Unfreeze' : 'Freeze'}
                  </button>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-100">ESPN Injury API</div>
                    <div className="text-slate-400 mt-1">
                      {ncaafSummary?.provider_usage.espn
                        ? `${ncaafSummary.provider_usage.espn.requests} requests · ${ncaafSummary.provider_usage.espn.records} injury rows`
                        : 'Not pulled this session'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFreezeEspn((value) => !value)}
                    className={`px-3 py-1.5 rounded-lg font-bold ${freezeEspn ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`}
                  >
                    {freezeEspn ? 'Unfreeze' : 'Freeze'}
                  </button>
                </div>
              </div>

              {ncaafSummary && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
                    <div className="bg-slate-950 rounded-lg p-3">
                      <div className="text-slate-500">Prop lines</div>
                      <div className="text-lg font-bold text-white">{ncaafSummary.props_count}</div>
                    </div>
                    <div className="bg-slate-950 rounded-lg p-3">
                      <div className="text-slate-500">Season stats</div>
                      <div className="text-lg font-bold text-white">{ncaafSummary.stats_count}</div>
                    </div>
                    <div className="bg-slate-950 rounded-lg p-3">
                      <div className="text-slate-500">Injuries</div>
                      <div className="text-lg font-bold text-white">{ncaafSummary.injuries_count}</div>
                    </div>
                    <div className="bg-slate-950 rounded-lg p-3">
                      <div className="text-slate-500">Credits this request</div>
                      <div className="text-lg font-bold text-amber-300">{ncaafSummary.credits_spent}</div>
                    </div>
                    <div className="bg-slate-950 rounded-lg p-3">
                      <div className="text-slate-500">Credits remaining</div>
                      <div className="text-lg font-bold text-emerald-300">
                        {ncaafSummary.credits_remaining ?? '—'}
                      </div>
                    </div>
                  </div>
                  {ncaafSummary.warnings.map((warning) => (
                    <p key={warning} className="text-xs text-amber-300" role="status">{warning}</p>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <input
                  value={ncaafSearch}
                  onChange={(event) => setNcaafSearch(event.target.value)}
                  placeholder="Search synced player, matchup, market, book, or injury status…"
                  className="w-full max-w-xl bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                />
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  {filteredEnrichedProps.length} of {enrichedProps.length} rows
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-[420px]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-950 text-slate-400 uppercase text-[10px]">
                    <tr>
                      <th className="px-3 py-2">Player</th>
                      <th className="px-3 py-2">Matchup</th>
                      <th className="px-3 py-2">Market</th>
                      <th className="px-3 py-2">Selection / Line</th>
                      <th className="px-3 py-2">Odds / Book</th>
                      <th className="px-3 py-2">Injury</th>
                      <th className="px-3 py-2">Season stats</th>
                      <th className="px-3 py-2">Data source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {filteredEnrichedProps.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-3 py-8 text-center text-slate-500">
                          No enriched props synced yet. Optionally enter teams, then click Sync NCAAF Data.
                        </td>
                      </tr>
                    ) : filteredEnrichedProps.map((prop) => (
                      <tr key={prop.record_id} className="hover:bg-slate-800/40">
                        <td className="px-3 py-3 font-bold text-slate-100">{prop.player_name}</td>
                        <td className="px-3 py-3 text-slate-300">{prop.matchup}</td>
                        <td className="px-3 py-3 text-slate-300">{prop.market}</td>
                        <td className="px-3 py-3 text-slate-200">
                          {prop.selection}{prop.line == null ? '' : ` ${prop.line}`}
                        </td>
                        <td className="px-3 py-3 text-slate-300">
                          {prop.odds ?? '—'} / {prop.bookmaker}
                        </td>
                        <td className="px-3 py-3 text-slate-300">
                          <span className={prop.injury_status ? 'text-amber-300' : 'text-emerald-300'}>
                            {prop.injury_status || 'No report'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-slate-400 max-w-xs">
                          {prop.season_stats?.length
                            ? prop.season_stats.slice(0, 5).map((stat) =>
                              `${stat.category}/${stat.stat_type}: ${stat.stat_value}`
                            ).join(' • ')
                            : 'No season metrics'}
                        </td>
                        <td className="px-3 py-3 text-slate-400">
                          The Odds API
                          {prop.season_stats?.length ? ' + CFBD' : ''}
                          {prop.injury_status ? ' + ESPN' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Slate Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-800 p-4 rounded-xl">
              <div className="flex flex-wrap items-center gap-3">
                {/* Sport Selector */}
                <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
                  {['ALL', 'NFL', 'NCAA'].map((l) => (
                    <button
                      key={l}
                      onClick={() => setLeagueFilter(l)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        leagueFilter === l ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>

                {/* Date Picker (Defaults to Today) */}
                <div className="flex items-center space-x-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800 text-xs">
                  <Calendar className="w-4 h-4 text-emerald-400" />
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="bg-transparent text-slate-200 focus:outline-none"
                  />
                </div>

                {/* Time Slot Buttons */}
                <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
                  <Clock className="w-3.5 h-3.5 text-slate-400 ml-2 mr-1" />
                  {(['ALL', 'EARLY', 'AFTERNOON', 'LATE'] as TimeSlot[]).map((slot) => (
                    <button
                      key={slot}
                      onClick={() => setTimeSlotFilter(slot)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        timeSlotFilter === slot ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {slot === 'EARLY' ? 'Early (12-2PM)' : slot === 'AFTERNOON' ? 'Afternoon (2-7PM)' : slot === 'LATE' ? 'Late (7PM+)' : 'All Slots'}
                    </button>
                  ))}
                </div>

                {/* Top Ranking Limit Selector */}
                <div className="flex items-center space-x-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800 text-xs">
                  <span className="text-slate-400 font-semibold">Rank Top:</span>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    step={1}
                    value={topLimit}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      setTopLimit(Number.isFinite(value) ? Math.min(999, Math.max(1, value)) : 1);
                    }}
                    className="w-16 bg-slate-900 text-emerald-400 font-bold focus:outline-none rounded px-2 py-1 text-center"
                    aria-label="Number of ranked props to show"
                  />
                </div>

                {/* Auto-Load Slate Button */}
                <button
                  disabled={isLoadingSlate}
                  onClick={async () => {
                    if (freezeOdds) {
                      setSlateStatus('Odds API pull is frozen. Unfreeze it in the NCAAF Data Sync panel to refresh.');
                      return;
                    }
                    setIsLoadingSlate(true);
                    setSlateStatus('');
                    try {
                      const res = await fetch(`/api/slate/autoload?league=${leagueFilter}&date=${selectedDate}`);
                      const data = await res.json();
                      if (res.ok && data.success) {
                        await fetchProps();
                        if (data.credits) setFeedCredits(data.credits);
                        setSlateStatus(data.message || `Loaded ${data.count || 0} current props.`);
                      } else {
                        setSlateStatus(data.message || data.error || 'Unable to load the current slate.');
                      }
                    } catch (err) {
                      console.error('Error auto-loading slate:', err);
                      setSlateStatus('Unable to reach the live odds feed. Please try again.');
                    } finally {
                      setIsLoadingSlate(false);
                    }
                  }}
                  className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 disabled:cursor-wait text-slate-950 font-bold px-4 py-2 rounded-xl text-xs transition-all shadow-lg shadow-emerald-500/20"
                >
                  {isLoadingSlate ? 'Loading current props...' : '⚡ Auto-Load Current Props'}
                </button>
                {slateStatus && (
                  <span className="text-xs text-slate-300" role="status">{slateStatus}</span>
                )}
                {feedCredits && (
                  <div className="text-[11px] text-slate-400 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
                    Odds credits: <span className="text-slate-200">{feedCredits.credits_used ?? '—'} used</span>
                    {' · '}
                    <span className="text-emerald-300">{feedCredits.credits_remaining ?? '—'} remaining</span>
                    {' · '}
                    last refresh: <span className="text-slate-200">{feedCredits.credits_spent} credits</span>
                    {' · '}
                    last API call: <span className="text-slate-200">{feedCredits.last_request_credits}</span>
                  </div>
                )}
              </div>

              {/* Player Search Bar */}
              <input
                type="text"
                placeholder="Search player or team..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-slate-950 border border-slate-800 text-xs px-3 py-2 rounded-xl text-slate-200 focus:outline-none focus:border-emerald-500 w-full sm:w-64"
              />
            </div>

            {/* Dashboard Table */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-bold text-slate-400 uppercase">
                      <th className="py-3.5 px-4">Rank</th>
                    <th className="py-3.5 px-4">Player</th>
                    <th className="py-3.5 px-4">Prop</th>
                      <th className="py-3.5 px-4">Exact Line</th>
                      <th className="py-3.5 px-4">Direction</th>
                      <th className="py-3.5 px-4">Model 3.2</th>
                      <th className="py-3.5 px-4">Evidence</th>
                      <th className="py-3.5 px-4">Sportsbook</th>
                      <th className="py-3.5 px-4">Data source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs">
                  {filteredProps.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="text-center py-8 text-slate-500">
                        No player props match the selected slate date, sport, or time slot. Click &quot;Auto-Load Slate Games&quot; to populate.
                      </td>
                    </tr>
                  ) : (
                      filteredProps.map((prop, index: number) => (
                      <tr key={prop.id} className="hover:bg-slate-800/40">
                          <td
                            className="py-3.5 px-4 font-bold text-slate-400 group relative"
                            title={`Rank ${index + 1} of ${rankedProps.length}; sorted by Model 3.2 score descending. Score: ${prop.modelScore}/100. Ties retain source order.`}
                          >
                            <span className="cursor-help border-b border-dotted border-slate-600">
                              {index + 1}
                            </span>
                            <span className="pointer-events-none absolute left-2 top-8 z-50 hidden group-hover:block w-72 rounded-lg border border-slate-700 bg-slate-950 p-3 text-[11px] font-normal leading-relaxed text-slate-300 shadow-xl">
                              Rank {index + 1} of {rankedProps.length} after current sport, date, time-slot, and search filters.
                              {' '}Rows are sorted by Model 3.2 readiness/model score descending. This row scored {prop.modelScore}/100;
                              ties retain their fetched order from the data source.
                            </span>
                          </td>
                        <td className="py-3.5 px-4 font-bold text-slate-100">{prop.player} ({prop.team})</td>
                        <td className="py-3.5 px-4 text-slate-300">{prop.propType}</td>
                        <td className="py-3.5 px-4 text-slate-200">{prop.sportsbookLine} ({prop.sportsbook})</td>
                          <td className="py-3.5 px-4 font-bold text-slate-200">
                            {prop.direction
                              ? `${prop.direction === 'over' ? 'O' : 'U'} ${prop.odds ?? ''}`.trim()
                              : 'NOT SET'}
                          </td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${prop.tierInfo.color}`}>
                              {prop.modelScore}/100 • {prop.tierInfo.label}
                          </span>
                        </td>
                          <td className="py-3.5 px-4">
                            <span className="text-slate-300">
                              {prop.bookmakers_count
                                ? `${prop.bookmakers_count}-book line${prop.consensus_line != null ? `; consensus ${prop.consensus_line}` : ''}; `
                                : `${prop.sportsbook} line; `}
                              {prop.roster_verified ? 'roster verified; ' : 'roster unverified; '}
                              {prop.missingGates?.length
                                ? `needs ${prop.missingGates.join(', ')}`
                                : 'all required inputs verified'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-300">
                            {prop.sportsbook || 'Not verified'}
                          </td>
                          <td className="py-3.5 px-4 text-slate-300">
                            {prop.source === 'odds_api'
                              ? `The Odds API${prop.roster_verified ? ' + ESPN roster' : ''}`
                              : 'Manual / clipboard'}
                          </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
                Ranked Team / Game Markets
              </h2>
              <p className="mt-2 text-xs text-slate-500">
                No verified team spread, moneyline, total, team-total or alternate-market data is currently loaded.
                Team/game markets require exact lines, implied points, pace, injuries and line movement before publication.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'admin' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-5xl mx-auto">
            {/* Clipboard Slate Import */}
            <div className="md:col-span-2 bg-slate-900 border border-slate-800 p-6 rounded-xl space-y-4">
              <div>
                <h2 className="text-xl font-bold text-white">Import from Clipboard</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Paste tab-, pipe-, or comma-separated rows. A header row is recommended:
                  Player, Team, League, Position, Prop Type, Sportsbook Line, Sportsbook, Odds, Kickoff.
                </p>
              </div>

              <textarea
                value={clipboardText}
                onChange={(e) => {
                  setClipboardText(e.target.value);
                  setImportStatus('');
                }}
                onPaste={(event) => {
                  event.preventDefault();
                  const pastedText = event.clipboardData?.getData('text/plain') ?? '';
                  setClipboardText(pastedText);
                  setImportStatus(
                    pastedText
                      ? 'Pasted text added. Review it, then load or import.'
                      : 'No text was found in the clipboard.'
                  );
                }}
                rows={5}
                placeholder={'Player\tTeam\tLeague\tPosition\tProp Type\tSportsbook Line\tSportsbook\tOdds\nCaleb Williams\tUSC\tNCAA\tQB\tPassing Yds\t285.5\tFanDuel\t-110'}
                className="w-full resize-y bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
              />

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={readClipboard}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold px-4 py-2.5 rounded-lg text-xs border border-slate-700"
                >
                  Read Clipboard
                </button>
                <button
                  type="button"
                  onClick={loadImportedProp}
                  className="bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold px-4 py-2.5 rounded-lg text-xs"
                >
                  Load First Row
                </button>
                <button
                  type="button"
                  onClick={importAllProps}
                  className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2.5 rounded-lg text-xs"
                >
                  Import All Rows
                </button>
              </div>

              {importStatus && (
                <p className="text-xs text-emerald-300" role="status">
                  {importStatus}
                </p>
              )}
            </div>

            {/* Model Weights Section */}
            <div className="bg-slate-900 border border-slate-800 p-6 rounded-xl space-y-6">
              <h2 className="text-xl font-bold text-white flex items-center space-x-2">
                <Sliders className="w-5 h-5 text-emerald-400" />
                <span>{NCAA_MODEL_3_2_VERSION} Fixed Weights</span>
              </h2>
              {Object.entries(NCAA_MODEL_3_2_WEIGHTS).map(([key, weight]) => (
                <div key={key} className="flex justify-between text-sm font-semibold">
                  <span className="text-slate-300">
                    {key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase())}
                  </span>
                  <span className="text-emerald-400">{weight}%</span>
                </div>
              ))}
            </div>

            {/* Add New Prop Form */}
            <div className="bg-slate-900 border border-slate-800 p-6 rounded-xl space-y-6">
              <h2 className="text-xl font-bold text-white flex items-center space-x-2">
                <PlusCircle className="w-5 h-5 text-emerald-400" />
                <span>Add Slate Player Prop</span>
              </h2>

              {isSuccessToast && (
                <div className="p-3 bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-sm rounded-lg flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Prop successfully added to Neon database!</span>
                </div>
              )}

              <form onSubmit={handleFormSubmit} className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Player Name</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Caleb Williams"
                      value={formData.player}
                      onChange={(e) => setFormData({ ...formData, player: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Team</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. USC"
                      value={formData.team}
                      onChange={(e) => setFormData({ ...formData, team: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">League</label>
                    <select
                      value={formData.league}
                      onChange={(e) => setFormData({ ...formData, league: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="NFL">NFL</option>
                      <option value="NCAA">NCAA</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Kickoff Time (EDT)</label>
                    <input
                      type="datetime-local"
                      value={formData.gameTime}
                      onChange={(e) => setFormData({ ...formData, gameTime: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Prop Type</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Passing Yds"
                      value={formData.propType}
                      onChange={(e) => setFormData({ ...formData, propType: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Sportsbook Line</label>
                    <input
                      type="number"
                      step="0.5"
                      required
                      placeholder="e.g. 285.5"
                      value={formData.sportsbookLine}
                      onChange={(e) => setFormData({ ...formData, sportsbookLine: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full mt-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 rounded-lg transition-all"
                >
                  Save & Add Prop
                </button>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}