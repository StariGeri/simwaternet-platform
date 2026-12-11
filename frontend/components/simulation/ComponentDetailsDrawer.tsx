'use client';

import { useIsDark } from '@/hooks/use-is-dark';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Junction, Pipe, Sink, SimulationHourData } from '@/types/simulation';
import { Building } from '@/types/building';
import { MapPin, Zap, Droplets, Clock, Home } from 'lucide-react';

interface ComponentDetailsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  component: Junction | Pipe | Sink | null;
  componentType: 'junction' | 'pipe' | 'sink' | null;
  simulationData?: SimulationHourData;
  buildings?: Building[];
  onJunctionClick?: (junctionId: string) => void;
  onPipeClick?: (pipeId: string) => void;
  onSinkClick?: (sinkId: string) => void;
}

export const ComponentDetailsDrawer = ({
  isOpen,
  onClose,
  component,
  componentType,
  simulationData,
  buildings = [],
  onJunctionClick,
  onPipeClick,
  onSinkClick,
}: ComponentDetailsDrawerProps) => {
  
  // Theme-aware styles
  const isDark = useIsDark();
  const cardBg = isDark ? 'bg-white/5' : 'bg-black/5';
  const cardBorder = isDark ? 'border-white/10' : 'border-black/10';
  const textPrimary = isDark ? 'text-white' : 'text-gray-900';
  const textSecondary = isDark ? 'text-white/70' : 'text-gray-600';
  const textMuted = isDark ? 'text-white/50' : 'text-gray-500';
  const progressBg = isDark ? 'bg-white/10' : 'bg-black/10';
  const sheetBg = isDark ? 'bg-black/95' : 'bg-white/95';
  const borderColor = isDark ? 'border-white/10' : 'border-black/10';

  const renderJunctionDetails = (junction: Junction) => (
    <div className="space-y-6">
      {/* Header with ID and Status */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className={`text-xl font-bold ${textPrimary} flex items-center gap-3`}>
            <div className="w-4 h-4 rounded-full bg-blue-400 shadow-lg shadow-blue-400/50"></div>
            {junction.id}
          </h3>
          <div className="flex gap-2">
            <Badge 
              className={`${junction.anomaly > 0 
                ? 'bg-red-500/20 text-red-400 border-red-500/30' 
                : 'bg-green-500/20 text-green-400 border-green-500/30'
              } border backdrop-blur-sm`}
            >
              {junction.anomaly > 0 ? 'Anomaly' : 'Normal'}
            </Badge>
            {junction.is_source && (
              <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30 border backdrop-blur-sm">
                Source
              </Badge>
            )}
          </div>
        </div>
        
        {/* Connected Components */}
        {simulationData && (
          <div className={`bg-white/5 rounded-lg p-3 border border-white/5 space-y-3`}>
            {/* Connected Pipes */}
            <div>
              <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-2`}>
                <Droplets className="h-4 w-4 text-cyan-400" />
                Connected Pipes
              </div>
              <div className="space-y-2">
                {(() => {
                  const incomingPipes = simulationData.pipes.filter(pipe => pipe.to_junction === junction.id);
                  const outgoingPipes = simulationData.pipes.filter(pipe => pipe.from_junction === junction.id);
                  
                  if (incomingPipes.length === 0 && outgoingPipes.length === 0) {
                    return <div className={`${textMuted} text-sm italic`}>No connected pipes found</div>;
                  }

                  return (
                    <>
                      {incomingPipes.length > 0 && (
                        <div>
                          <div className={`text-xs ${textMuted} uppercase tracking-wide mb-2`}>Incoming ({incomingPipes.length})</div>
                          <div className="grid grid-cols-2 gap-2">
                            {incomingPipes.map(pipe => (
                              <div key={pipe.id} className="flex items-center gap-2">
                                {onPipeClick ? (
                                  <button
                                    onClick={() => onPipeClick(pipe.id)}
                                    className="text-cyan-400 font-mono text-sm hover:text-cyan-300 hover:bg-cyan-400/10 px-2 py-1 rounded transition-colors cursor-pointer"
                                    title="Click to view pipe details"
                                  >
                                    {pipe.id}
                                  </button>
                                ) : (
                                  <span className="text-cyan-400 font-mono text-sm">{pipe.id}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      
                      {outgoingPipes.length > 0 && (
                        <div className={incomingPipes.length > 0 ? "mt-3" : ""}>
                          <div className={`text-xs ${textMuted} uppercase tracking-wide mb-2`}>Outgoing ({outgoingPipes.length})</div>
                          <div className="grid grid-cols-2 gap-2">
                            {outgoingPipes.map(pipe => (
                              <div key={pipe.id} className="flex items-center gap-2">
                                {onPipeClick ? (
                                  <button
                                    onClick={() => onPipeClick(pipe.id)}
                                    className="text-cyan-400 font-mono text-sm hover:text-cyan-300 hover:bg-cyan-400/10 px-2 py-1 rounded transition-colors cursor-pointer"
                                    title="Click to view pipe details"
                                  >
                                    {pipe.id}
                                  </button>
                                ) : (
                                  <span className="text-cyan-400 font-mono text-sm">{pipe.id}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
            
            {/* Connected Sinks */}
            <div>
              <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-2`}>
                <Droplets className="h-4 w-4 text-purple-400" />
                Connected Sinks
              </div>
              <div className="space-y-2">
                {(() => {
                  const connectedSinks = simulationData.sinks.filter(sink => sink.junction_id === junction.id);
                  
                  if (connectedSinks.length === 0) {
                    return <div className={`${textMuted} text-sm italic`}>No connected sinks found</div>;
                  }

                  return (
                    <div className="grid grid-cols-2 gap-2">
                      {connectedSinks.map(sink => (
                        <div key={sink.id} className="flex items-center gap-2">
                          {onSinkClick ? (
                            <button
                              onClick={() => onSinkClick(sink.id)}
                              className="text-purple-400 font-mono text-sm hover:text-purple-300 hover:bg-purple-400/10 px-2 py-1 rounded transition-colors cursor-pointer"
                              title="Click to view sink details"
                            >
                              {sink.id}
                            </button>
                          ) : (
                            <span className="text-purple-400 font-mono text-sm">{sink.id}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Location & Pressure - Full Width */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-3`}>
          <MapPin className="h-4 w-4 text-blue-400" />
          Location & Pressure Data
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Position</div>
            <div className="text-blue-400 font-mono text-sm">{junction.coordinates?.[0]?.toFixed(1) || 'N/A'}, {junction.coordinates?.[1]?.toFixed(1) || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>x, y coordinates</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Height</div>
            <div className="text-blue-400 font-mono text-sm">{junction.height_m?.toFixed(1) || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>meters</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Pressure</div>
            <div className="text-green-400 font-mono text-sm">{junction.pn_bar?.toFixed(2) || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>bar current</div>
          </div>
        </div>
        <div className={`mt-4 pt-3 border-t ${borderColor}`}>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex justify-between items-center">
              <span className={`${textSecondary} text-xs`}>Max Pressure:</span>
              <span className={`${textPrimary} font-mono text-xs`}>{junction.p_bar_max?.toFixed(2) || 'N/A'} bar</span>
            </div>
            <div className="flex justify-between items-center">
              <span className={`${textSecondary} text-xs`}>Pressure Drop:</span>
              <span className="text-orange-400 font-mono text-xs">{junction.pressure_drop?.toFixed(2) || 'N/A'} bar</span>
            </div>
          </div>
        </div>
      </div>



      {/* Age & Wear - Full Width */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-3`}>
          <Clock className={`h-4 w-4 text-purple-400`} />
          Age & System Analysis
        </div>
        <div className={`grid grid-cols-3 gap-4 mb-4`}>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Age</div>
            <div className={`${textPrimary} font-mono text-sm`}>{junction.age || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>years</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Age Factor</div>
            <div className={`text-purple-400 font-mono text-sm`}>{junction.age_factor ? (junction.age_factor * 100).toFixed(1) : 'N/A'}%</div>
            <div className={`text-xs ${textSecondary}`}>degradation</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Time</div>
            <div className={`text-yellow-400 font-mono text-sm`}>{junction.time_hour !== undefined ? junction.time_hour.toString().padStart(2, '0') : 'N/A'}:00</div>
            <div className={`text-xs ${textSecondary}`}>current hour</div>
          </div>
        </div>
        <div className="space-y-2">
          {(() => {
            const baseline = Math.min(Math.max(junction.age_wear_threshold || 0, 0), 100);
            return (
              <div className={`flex justify-between items-center text-xs ${textMuted}`}>
                <span>Age baseline: {baseline.toFixed(1)}%</span>
                <span>Current: {(junction.wear || 0).toFixed(1)}%</span>
              </div>
            );
          })()}
          <div className="flex justify-between items-center">
            <span className={`${textSecondary} text-sm`}>Wear Level</span>
            <span className={`${textPrimary} text-sm font-mono`}>
              {junction.wear?.toFixed(1) || 'N/A'}%
            </span>
          </div>
          <div className={`w-full ${progressBg} rounded-full h-2 relative`}>
            <div 
              className={`h-2 rounded-full transition-all duration-300 ${
                (junction.wear || 0) > 80 
                  ? 'bg-red-400' 
                  : (junction.wear || 0) > 60 
                    ? 'bg-yellow-400' 
                    : 'bg-green-400'
              }`}
              style={{ width: `${Math.min(junction.wear || 0, 100)}%` }}
            ></div>
            <div
              className="absolute -top-1 h-4 w-[2px] bg-cyan-400"
              style={{ left: `calc(${Math.min(Math.max(junction.age_wear_threshold || 0, 0), 100)}% - 1px)` }}
              title={`Age baseline: ${(junction.age_wear_threshold || 0).toFixed(1)}%`}
            ></div>
          </div>
          <div className={`flex justify-between text-xs ${textMuted}`}>
            <span>0% New</span>
            <span>100% Critical</span>
          </div>
        </div>
        <div className={`mt-4 pt-3 border-t ${borderColor}`}>
          <div className="flex justify-between items-center">
            <span className={`${textSecondary} text-xs`}>Pressure Factor:</span>
            <span className={`${textPrimary} font-mono text-xs`}>{junction.pressure_factor || 'N/A'}</span>
          </div>
        </div>
      </div>
    </div>
  );

  const renderPipeDetails = (pipe: Pipe) => (
    <div className="space-y-6">
      {/* Header with ID and Status */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className={`text-xl font-bold ${textPrimary} flex items-center gap-3`}>
            <div className={`w-4 h-1 bg-blue-400 rounded shadow-lg shadow-blue-400/50`}></div>
            {pipe.id}
          </h3>
          <Badge 
            className={`${pipe.anomaly > 0 
              ? 'bg-red-500/20 text-red-400 border-red-500/30' 
              : 'bg-green-500/20 text-green-400 border-green-500/30'
            } border backdrop-blur-sm`}
          >
            {pipe.anomaly > 0 ? 'Anomaly' : 'Normal'}
          </Badge>
        </div>
        
        {/* Connections */}
        <div className={`bg-white/5 rounded-lg p-3 border border-white/5`}>
          <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-2`}>
            <MapPin className="h-4 w-4 text-blue-400" />
            Connections
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className={`${textSecondary}`}>From:</span>
              {onJunctionClick ? (
                <button
                  onClick={() => onJunctionClick(pipe.from_junction)}
                  className={`text-blue-400 font-mono hover:text-blue-300 hover:bg-blue-400/10 px-2 py-1 rounded transition-colors cursor-pointer`}
                  title="Click to view junction details"
                >
                  {pipe.from_junction}
                </button>
              ) : (
                <span className={`text-blue-400 font-mono`}>{pipe.from_junction}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className={`${textSecondary}`}>To:</span>
              {onJunctionClick ? (
                <button
                  onClick={() => onJunctionClick(pipe.to_junction)}
                  className={`text-blue-400 font-mono hover:text-blue-300 hover:bg-blue-400/10 px-2 py-1 rounded transition-colors cursor-pointer`}
                  title="Click to view junction details"
                >
                  {pipe.to_junction}
                </button>
              ) : (
                <span className={`text-blue-400 font-mono`}>{pipe.to_junction}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Flow Data - Full Width */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-3`}>
          <Droplets className="h-4 w-4 text-cyan-400" />
          Flow & Pressure Data
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Volume Flow</div>
            <div className="text-cyan-400 font-mono text-sm">{pipe.vdot_m3_per_s ? pipe.vdot_m3_per_s.toExponential(2) : 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>m³/s</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Velocity</div>
            <div className="text-cyan-400 font-mono text-sm">{pipe.v_mean_m_per_s?.toFixed(4) || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>m/s</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Reynolds</div>
            <div className={`text-yellow-400 font-mono text-sm`}>{pipe.reynolds?.toFixed(1) || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>-</div>
          </div>
        </div>
        <div className={`mt-4 pt-3 border-t ${borderColor}`}>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Mass Flow</div>
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <span className={`${textSecondary} text-xs`}>From:</span>
                  <span className={`${textPrimary} font-mono text-xs`}>{pipe.mdot_from_kg_per_s?.toFixed(4) || 'N/A'} kg/s</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className={`${textSecondary} text-xs`}>To:</span>
                  <span className={`${textPrimary} font-mono text-xs`}>{pipe.mdot_to_kg_per_s?.toFixed(4) || 'N/A'} kg/s</span>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Pressure</div>
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <span className={`${textSecondary} text-xs`}>From:</span>
                  <span className={`text-green-400 font-mono text-xs`}>{pipe.p_from_bar?.toFixed(2) || 'N/A'} bar</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className={`${textSecondary} text-xs`}>To:</span>
                  <span className={`text-green-400 font-mono text-xs`}>{pipe.p_to_bar?.toFixed(2) || 'N/A'} bar</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className={`${textSecondary} text-xs`}>Δ:</span>
                  <span className="text-orange-400 font-mono text-xs">{(pipe.p_from_bar && pipe.p_to_bar) ? (pipe.p_from_bar - pipe.p_to_bar).toFixed(2) : 'N/A'} bar</span>
                </div>
              </div>
            </div>
          </div>
          <div className={`mt-4 pt-3 border-t ${borderColor}`}>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Sizing</div>
                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <span className={`${textSecondary} text-xs`}>Diameter:</span>
                    <span className={`${textPrimary} font-mono text-xs`}>
                      {pipe.diameter_mm && pipe.diameter_mm > 0 ? `${pipe.diameter_mm.toFixed(1)} mm` : 'N/A'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className={`${textSecondary} text-xs`}>Length:</span>
                    <span className={`${textPrimary} font-mono text-xs`}>
                      {pipe.length_m && pipe.length_m > 0 ? `${pipe.length_m.toFixed(1)} m` : 'N/A'}
                    </span>
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Material</div>
                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <span className={`${textSecondary} text-xs`}>Type:</span>
                    <span className={`${textPrimary} font-mono text-xs`}>
                      {pipe.material ? pipe.material.toUpperCase() : 'N/A'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className={`${textSecondary} text-xs`}>Roughness:</span>
                    <span className={`${textPrimary} font-mono text-xs`}>
                      {pipe.k_mm && pipe.k_mm > 0 ? `${pipe.k_mm.toFixed(4)} mm` : 'N/A'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className={`h-px bg-gradient-to-r from-transparent via-white/20 to-transparent`}></div>

      {/* Age & Wear - Full Width */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-3`}>
          <Clock className={`h-4 w-4 text-purple-400`} />
          Age & Wear Analysis
        </div>
        <div className={`grid grid-cols-3 gap-4 mb-4`}>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Age</div>
            <div className={`${textPrimary} font-mono text-sm`}>{pipe.age || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>years</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Age Factor</div>
            <div className={`text-purple-400 font-mono text-sm`}>{pipe.age_factor ? (pipe.age_factor * 100).toFixed(1) : 'N/A'}%</div>
            <div className={`text-xs ${textSecondary}`}>degradation</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Intensity</div>
            <div className={`text-yellow-400 font-mono text-xs`}>{pipe.intensity_factor ? pipe.intensity_factor.toExponential(2) : 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>factor</div>
          </div>
        </div>
        <div className="space-y-2">
          {(() => {
            const baseline = Math.min(Math.max(pipe.age_wear_threshold || 0, 0), 100);
            return (
              <div className={`flex justify-between items-center text-xs ${textMuted}`}>
                <span>Age baseline: {baseline.toFixed(1)}%</span>
                <span>Current: {(pipe.wear || 0).toFixed(1)}%</span>
              </div>
            );
          })()}
          <div className="flex justify-between items-center">
            <span className={`${textSecondary} text-sm`}>Wear Level</span>
            <span className={`${textPrimary} text-sm font-mono`}>
              {pipe.wear?.toFixed(1) || 'N/A'}%
            </span>
          </div>
          <div className={`w-full ${progressBg} rounded-full h-2 relative`}>
            <div 
              className={`h-2 rounded-full transition-all duration-300 ${
                (pipe.wear || 0) > 80 
                  ? 'bg-red-400' 
                  : (pipe.wear || 0) > 60 
                    ? 'bg-yellow-400' 
                    : 'bg-green-400'
              }`}
              style={{ width: `${Math.min(pipe.wear || 0, 100)}%` }}
            ></div>
            <div
              className="absolute -top-1 h-4 w-[2px] bg-cyan-400"
              style={{ left: `calc(${Math.min(Math.max(pipe.age_wear_threshold || 0, 0), 100)}% - 1px)` }}
              title={`Age baseline: ${(pipe.age_wear_threshold || 0).toFixed(1)}%`}
            ></div>
          </div>
          <div className={`flex justify-between text-xs ${textMuted}`}>
            <span>0% New</span>
            <span>100% Critical</span>
          </div>
        </div>
      </div>
    </div>
  );

  const renderSinkDetails = (sink: Sink) => {
    // Find the building associated with this sink
    const building = buildings.find(b => b.id === sink.building_id);
    const hasUsageInputs =
      sink.hourly_flow !== undefined && sink.hourly_flow !== null &&
      sink.max_hourly_consumption !== undefined && sink.max_hourly_consumption !== null &&
      sink.max_hourly_consumption > 0;
    const usagePercent = hasUsageInputs
      ? Math.min(Math.max((sink.hourly_flow / sink.max_hourly_consumption) * 100, 0), 100)
      : null;
    
    return (
    <div className="space-y-6">
      {/* Header with ID and Status */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className={`text-xl font-bold ${textPrimary} flex items-center gap-3`}>
              <div className={`w-3 h-3 bg-purple-400 shadow-lg shadow-purple-400/50`} style={{clipPath: 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)'}}></div>
              {sink.id}
            </h3>
            {building && (
              <div className={`flex items-center gap-2 mt-2 ${textSecondary} text-sm`}>
                <Home className="h-3.5 w-3.5" />
                <span className="capitalize">{building.building_type.replace(/_/g, ' ')}</span>
              </div>
            )}
          </div>
          <Badge 
            className={`${sink.anomaly > 0 
              ? 'bg-red-500/20 text-red-400 border-red-500/30' 
              : 'bg-green-500/20 text-green-400 border-green-500/30'
            } border backdrop-blur-sm`}
          >
            {sink.anomaly > 0 ? 'Anomaly' : 'Normal'}
          </Badge>
        </div>
        
        {/* Connected Junction */}
        {sink.junction_id && (
          <div className={`bg-white/5 rounded-lg p-3 border border-white/5`}>
            <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-2`}>
              <MapPin className="h-4 w-4 text-blue-400" />
              Connected Junction
            </div>
            <div className="flex items-center gap-2">
              <span className={`${textSecondary}`}>Junction:</span>
              {onJunctionClick ? (
                <button
                  onClick={() => onJunctionClick(sink.junction_id!)}
                  className="text-blue-400 font-mono hover:text-blue-300 hover:bg-blue-400/10 px-2 py-1 rounded transition-colors cursor-pointer"
                  title="Click to view junction details"
                >
                  {sink.junction_id}
                </button>
              ) : (
                <span className="text-blue-400 font-mono">{sink.junction_id}</span>
              )}
            </div>
          </div>
        )}
      </div>

      {building && (
        <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
          <div className={`text-sm font-medium mb-3 ${textPrimary}`}>Building</div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Number</div>
              <div className={`${textPrimary} font-mono text-sm`}>#{building.id}</div>
            </div>
            <div className="space-y-1">
              <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Floor area</div>
              <div className={`${textPrimary} font-mono text-sm`}>
                {building.area !== undefined && building.area !== null ? building.area.toFixed(1) : 'Not set'}
              </div>
              <div className={`text-xs ${textSecondary}`}>m²</div>
            </div>
          </div>
        </div>
      )}

      {/* Water Consumption - Full Width */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-3`}>
          <Droplets className="h-4 w-4 text-cyan-400" />
          Water Consumption Analysis
        </div>
        <div className={`grid grid-cols-3 gap-4 mb-4`}>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Current Flow</div>
            <div className="text-cyan-400 font-mono text-sm">{sink.hourly_flow?.toFixed(2) || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>L/h</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Max Flow</div>
            <div className={`${textPrimary} font-mono text-sm`}>{sink.max_hourly_consumption?.toFixed(2) || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>L/h</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Mass Flow</div>
            <div className={`text-cyan-400 font-mono text-xs`}>{sink.mdot_kg_per_s?.toFixed(4) || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>kg/s</div>
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <span className={`${textSecondary} text-sm`}>Usage Level</span>
            <span className={`${textPrimary} text-sm font-mono`}>
              {usagePercent !== null ? `${usagePercent.toFixed(1)}%` : 'N/A'}
            </span>
          </div>
          <div className={`w-full ${progressBg} rounded-full h-2`}>
            <div 
              className={`h-2 rounded-full bg-gradient-to-r from-cyan-400 to-blue-500 transition-all duration-300`}
              style={{ width: `${usagePercent ?? 0}%` }}
            ></div>
          </div>
          <div className={`flex justify-between text-xs ${textMuted}`}>
            <span>Minimum</span>
            <span>Maximum</span>
          </div>
        </div>
      </div>

      <div className={`h-px bg-gradient-to-r from-transparent via-white/20 to-transparent`}></div>

      {/* Age & Wear - Full Width */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-3`}>
          <Clock className={`h-4 w-4 text-purple-400`} />
          Age & Wear Analysis
        </div>
        <div className={`grid grid-cols-3 gap-4 mb-4`}>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Age</div>
            <div className={`${textPrimary} font-mono text-sm`}>{sink.age || 'N/A'}</div>
            <div className={`text-xs ${textSecondary}`}>years</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Age Factor</div>
            <div className={`text-purple-400 font-mono text-sm`}>{sink.age_factor ? (sink.age_factor * 100).toFixed(1) : 'N/A'}%</div>
            <div className={`text-xs ${textSecondary}`}>degradation</div>
          </div>
          <div className="space-y-1">
            <div className={`text-xs ${textMuted} uppercase tracking-wide`}>Time</div>
            <div className={`text-yellow-400 font-mono text-sm`}>{sink.time_hour !== undefined ? sink.time_hour.toString().padStart(2, '0') : 'N/A'}:00</div>
            <div className={`text-xs ${textSecondary}`}>current hour</div>
          </div>
        </div>
        <div className="space-y-2">
          {(() => {
            const baseline = Math.min(Math.max(sink.age_wear_threshold || 0, 0), 100);
            return (
              <div className={`flex justify-between items-center text-xs ${textMuted}`}>
                <span>Age baseline: {baseline.toFixed(1)}%</span>
                <span>Current: {(sink.wear || 0).toFixed(1)}%</span>
              </div>
            );
          })()}
          <div className="flex justify-between items-center">
            <span className={`${textSecondary} text-sm`}>Wear Level</span>
            <span className={`${textPrimary} text-sm font-mono`}>
              {sink.wear?.toFixed(1) || 'N/A'}%
            </span>
          </div>
          <div className={`w-full ${progressBg} rounded-full h-2 relative`}>
            <div 
              className={`h-2 rounded-full transition-all duration-300 ${
                (sink.wear || 0) > 80 
                  ? 'bg-red-400' 
                  : (sink.wear || 0) > 60 
                    ? 'bg-yellow-400' 
                    : 'bg-green-400'
              }`}
              style={{ width: `${Math.min(sink.wear || 0, 100)}%` }}
            ></div>
            <div
              className="absolute -top-1 h-4 w-[2px] bg-cyan-400"
              style={{ left: `calc(${Math.min(Math.max(sink.age_wear_threshold || 0, 0), 100)}% - 1px)` }}
              title={`Age baseline: ${(sink.age_wear_threshold || 0).toFixed(1)}%`}
            ></div>
          </div>
          <div className={`flex justify-between text-xs ${textMuted}`}>
            <span>0% New</span>
            <span>100% Critical</span>
          </div>
        </div>
      </div>

      <div className={`h-px bg-gradient-to-r from-transparent via-white/20 to-transparent`}></div>

      {/* System Factors */}
      <div className={`${cardBg} backdrop-blur-sm rounded-xl p-4 border ${cardBorder}`}>
        <div className={`flex items-center gap-2 text-sm font-medium ${textPrimary} mb-3`}>
          <Zap className={`h-4 w-4 text-yellow-400`} />
          System Factors
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="flex justify-between items-center">
            <span className={`${textSecondary} text-xs`}>Consumption Factor:</span>
            <span className={`${textPrimary} font-mono text-xs`}>{sink.consumption_factor || 'N/A'}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className={`${textSecondary} text-xs`}>Intensity Factor:</span>
            <span className={`text-yellow-400 font-mono text-xs`}>{sink.intensity_factor || 'N/A'}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

  const getTitle = () => {
    switch (componentType) {
      case 'junction':
        return 'Junction Details';
      case 'pipe':
        return 'Pipe Details';
      case 'sink':
        return 'Sink Details';
      default:
        return 'Component Details';
    }
  };

  const getDescription = () => {
    switch (componentType) {
      case 'junction':
        return 'Water network junction information';
      case 'pipe':
        return 'Water pipe connection information';
      case 'sink':
        return 'Water consumption point information';
      default:
        return 'Component information';
    }
  };

  return (
    <Sheet open={isOpen && component !== null && componentType !== null} onOpenChange={(open) => { if (!open) onClose(); }} modal={false}>
      <SheetContent 
        className={`w-[400px] sm:w-[540px] ${sheetBg} backdrop-blur-xl ${borderColor}`}
        onInteractOutside={(event) => event.preventDefault()}
      >
        {component && componentType && (
          <>
            <SheetHeader className={`border-b ${borderColor} pb-4`}>
              <SheetTitle className={`${textPrimary} text-xl font-bold`}>{getTitle()}</SheetTitle>
              <SheetDescription className={`${textSecondary}`}>{getDescription()}</SheetDescription>
            </SheetHeader>
            
            <ScrollArea className={`h-[calc(100vh-120px)] mt-6`}>
              <div className={`pr-4`}>
                {componentType === 'junction' && renderJunctionDetails(component as Junction)}
                {componentType === 'pipe' && renderPipeDetails(component as Pipe)}
                {componentType === 'sink' && renderSinkDetails(component as Sink)}
              </div>
            </ScrollArea>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};
