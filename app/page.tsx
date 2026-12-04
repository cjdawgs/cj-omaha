"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { 
  Trophy, Sliders, PlusCircle, BarChart3, CheckCircle2, Calendar, Clock
} from 'lucide-react';
import { getTodayDateString, getTimeSlotFromDate, TimeSlot } from '@/lib/slates';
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
    roleVerified: prop.roleStatus !== undefined,
    sportsbookLine: line,
  });
};

export default function Home() {
  const [propsData, setPropsData] = useState<PropRecord[]>([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  
  // Slate Control States
  const [leagueFilter, setLeagueFilter] = useState('NCAA');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString());
  const [timeSlotFilter, setTimeSlotFilter] = useState<TimeSlot>('ALL');
  const [topLimit, setTopLimit] = useState<number>(10); // Ranking limit state (default 10)
  
  const [searchQuery, setSearchQuery] = useState('');
  const [isSuccessToast, setIsSuccessToast] = useState(false);
  const [clipboardText, setClipboardText] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [slateStatus, setSlateStatus] = useState('');
  const [isLoadingSlate, setIsLoadingSlate] = useState(false);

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

  useEffect(() => {
    void fetchProps();
  }, []);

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
      return { ...prop, ...calc, tierInfo: getConfidenceTier(calc.modelScore) };
    });
  }, [propsData]);

  const filteredProps = useMemo(() => {
    return evaluatedProps.filter((p) => {
      // 1. Sport Filter Validation
      if (leagueFilter !== 'ALL' && p.league !== leagueFilter) return false;

      // 2. Date Filter Validation
      if (selectedDate && p.gameTime) {
        const propDate = new Date(p.gameTime).toISOString().split('T')[0];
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
    })
    .sort((a, b) => b.modelScore - a.modelScore)
    .slice(0, topLimit); // Restricts list to the selected Top N ranking limit
  }, [evaluatedProps, leagueFilter, selectedDate, timeSlotFilter, searchQuery, topLimit]);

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
                  <select
                    value={topLimit}
                    onChange={(e) => setTopLimit(Number(e.target.value))}
                    className="bg-slate-900 text-emerald-400 font-bold focus:outline-none cursor-pointer rounded px-1 py-0.5"
                  >
                    <option value={5}>Top 5</option>
                    <option value={10}>Top 10</option>
                    <option value={15}>Top 15</option>
                    <option value={20}>Top 20</option>
                  </select>
                </div>

                {/* Auto-Load Slate Button */}
                <button
                  disabled={isLoadingSlate}
                  onClick={async () => {
                    setIsLoadingSlate(true);
                    setSlateStatus('');
                    try {
                      const res = await fetch(`/api/slate/autoload?league=${leagueFilter}&date=${selectedDate}`);
                      const data = await res.json();
                      if (res.ok && data.success) {
                        await fetchProps();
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
                      <th className="py-3.5 px-4">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs">
                  {filteredProps.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-8 text-slate-500">
                        No player props match the selected slate date, sport, or time slot. Click &quot;Auto-Load Slate Games&quot; to populate.
                      </td>
                    </tr>
                  ) : (
                      filteredProps.map((prop, index: number) => (
                      <tr key={prop.id} className="hover:bg-slate-800/40">
                          <td className="py-3.5 px-4 font-bold text-slate-400">{index + 1}</td>
                        <td className="py-3.5 px-4 font-bold text-slate-100">{prop.player} ({prop.team})</td>
                        <td className="py-3.5 px-4 text-slate-300">{prop.propType}</td>
                        <td className="py-3.5 px-4 text-slate-200">{prop.sportsbookLine} ({prop.sportsbook})</td>
                          <td className="py-3.5 px-4 font-bold text-slate-200">{prop.direction ? prop.direction.toUpperCase() : 'UNVERIFIED'}</td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${prop.tierInfo.color}`}>
                              {prop.modelScore} • {prop.tierInfo.label}
                          </span>
                        </td>
                          <td className="py-3.5 px-4">
                            <span className="text-slate-300">
                              {prop.evidenceStatus.toUpperCase()}
                              {prop.missingGates?.length ? ` — missing: ${prop.missingGates.join(', ')}` : ''}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-300">{prop.sportsbook || 'Not verified'}</td>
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