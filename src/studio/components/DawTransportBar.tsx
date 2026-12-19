import { useRef } from 'react';
import {
  formatBarBeat,
  formatSmpte,
  type AudioAnalysis,
  type AudioMode,
  type LoudnessReport,
  type ProjectDefinition,
} from '../../engine';

interface DawTransportBarProps {
  project: ProjectDefinition;
  currentTime: number;
  playing: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  onRewind: () => void;
  loudness: LoudnessReport | null;
  audioAnalysis: AudioAnalysis | null;
  audioMode: AudioMode;
  onChangeAudioMode: (mode: AudioMode) => void;
  onImportAudioFile: (file: File) => void;
  importedTrackName: string | null;
  rightMode: 'master-summary' | 'bounce';
  bouncing: boolean;
  onBounceWav: () => void;
}

export function DawTransportBar({
  project,
  currentTime,
  playing,
  onTogglePlay,
  onStop,
  onRewind,
  loudness,
  audioAnalysis,
  audioMode,
  onChangeAudioMode,
  onImportAudioFile,
  importedTrackName,
  rightMode,
  bouncing,
  onBounceWav,
}: DawTransportBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const intLufs = loudness ? loudness.integratedLufs.toFixed(1) : project.audio.targetLufs.toFixed(1);
  const truePeak = loudness
    ? loudness.truePeakDbtp.toFixed(1)
    : project.audio.truePeakCeilingDb.toFixed(1);
  const displayBpm =
    audioMode !== 'procedural' && audioAnalysis
      ? audioAnalysis.estimatedBpm
      : project.timeline.bpm;

  return (
    <div className="panel daw-transport-bar">
      <div className="transport-buttons">
        <button type="button" className="t-btn" title="Rewind to start" onClick={onRewind}>
          ⏮
        </button>
        <button type="button" className="t-btn" title="Stop" onClick={onStop}>
          ■
        </button>
        <button
          type="button"
          className={`t-btn ${playing ? 'play-active' : ''}`}
          title="Play / Pause (Space)"
          onClick={onTogglePlay}
        >
          {playing ? '❚❚' : '▶'}
        </button>
        <button type="button" className="t-btn" title="Loop" onClick={onRewind}>
          ↻
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportAudioFile(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className={`micro-btn ${importedTrackName ? 'active' : ''}`}
          style={{ marginLeft: 8 }}
          title="Import external MP3 / WAV / OGG track for MIR beat analysis, fades & crossfades"
          onClick={() => fileInputRef.current?.click()}
        >
          {importedTrackName ? `♪ ${importedTrackName.slice(0, 18)}` : '+ Import Audio'}
        </button>

        {(importedTrackName || (project.audio.externalClips?.length ?? 0) > 0) && (
          <select
            className="project-picker"
            aria-label="Audio Mode"
            value={audioMode}
            onChange={(e) => onChangeAudioMode(e.target.value as AudioMode)}
          >
            <option value="external">External</option>
            <option value="hybrid">Hybrid</option>
            <option value="procedural">Procedural</option>
          </select>
        )}
      </div>

      <div className="daw-lcd">
        <div className="lcd-cell">
          <span className="lcd-val">{formatBarBeat(currentTime, displayBpm)}</span>
          <span className="lcd-sub">BAR · BEAT · DIV · TICK</span>
        </div>
        <div className="lcd-cell">
          <span className="lcd-val accent">
            {formatSmpte(currentTime, project.timeline.fps)}
          </span>
          <span className="lcd-sub">SMPTE · {project.timeline.fps} FPS</span>
        </div>
        <div className="lcd-cell">
          <span className="lcd-val">{displayBpm}</span>
          <span className="lcd-sub">
            {audioMode !== 'procedural' && audioAnalysis
              ? `MIR · ${audioAnalysis.beats.length} BEATS`
              : 'BPM · A TICK A BEAT'}
          </span>
        </div>
        <div className="lcd-cell">
          <span className="lcd-val">4/4</span>
          <span className="lcd-sub">{audioMode.toUpperCase()}</span>
        </div>
      </div>

      <div className="transport-right">
        {rightMode === 'master-summary' ? (
          <>
            <span>
              Master <strong>{intLufs} LUFS</strong> · <strong>{truePeak} dBTP</strong>
            </span>
            <button
              type="button"
              className="micro-btn"
              disabled={bouncing}
              onClick={onBounceWav}
            >
              {bouncing ? 'Bouncing…' : 'Bounce WAV'}
            </button>
          </>
        ) : (
          <>
            <span>
              Bounce <strong>{Math.round(project.audio.sampleRate / 1000)} kHz</strong> · 24-bit ·
              stems sum to the mix
            </span>
            <button
              type="button"
              className="micro-btn active"
              disabled={bouncing}
              onClick={onBounceWav}
            >
              {bouncing ? 'Bouncing…' : 'Export WAV'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
