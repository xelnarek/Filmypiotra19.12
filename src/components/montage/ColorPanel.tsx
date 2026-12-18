import React from 'react';
import { RotateCcw } from 'lucide-react';
import type { ColorAdjustments, ColorGradePreset } from '../../types/project';
import { COLOR_GRADE_PRESETS } from '../../core/timelineEngine';

interface ColorPanelProps {
  colorPreset: ColorGradePreset;
  colorGrade: ColorAdjustments;
  onSelectPreset: (preset: ColorGradePreset) => void;
  onUpdateGrade: (updates: Partial<ColorAdjustments>) => void;
}

const PRESET_SWATCHES: Record<ColorGradePreset, string> = {
  none: 'from-[#3B4252] via-[#5E677A] to-[#9AA5B8]',
  cinematic_warm: 'from-[#3A2315] via-[#B46A28] to-[#F6C46D]',
  teal_orange: 'from-[#0F3D4C] via-[#2B7A78] to-[#E68A3E]',
  beauty_glow: 'from-[#6B4A4A] via-[#C99A8C] to-[#F5DFD2]',
  nordic_frost: 'from-[#1B2B3A] via-[#557A95] to-[#B7D0E1]',
  vintage_35mm: 'from-[#2F2620] via-[#7A634C] to-[#C8B296]',
  moody_noir: 'from-[#0C0D10] via-[#4A4E57] to-[#D4D8DF]',
  vibrant_pop: 'from-[#223B7A] via-[#C44569] to-[#F5B041]'
};

const SLIDERS: Array<{
  key: keyof ColorAdjustments;
  label: string;
  min: number;
  max: number;
  unit?: string;
}> = [
  { key: 'brightness', label: 'Jasność', min: 50, max: 150, unit: '%' },
  { key: 'contrast', label: 'Kontrast', min: 50, max: 160, unit: '%' },
  { key: 'saturation', label: 'Nasycenie', min: 0, max: 200, unit: '%' },
  { key: 'warmth', label: 'Temperatura barw', min: -50, max: 50 },
  { key: 'vignette', label: 'Winieta', min: 0, max: 100, unit: '%' },
  { key: 'glow', label: 'Poświata', min: 0, max: 100, unit: '%' }
];

export function ColorPanel({
  colorPreset,
  colorGrade,
  onSelectPreset,
  onUpdateGrade
}: ColorPanelProps) {
  return (
    <div className="space-y-5">
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[#F5F7FA]">Profile filmowe</h3>
          <button
            type="button"
            onClick={() => onSelectPreset('none')}
            className="inline-flex items-center gap-1 text-[11px] text-[#A9B3C1] hover:text-[#00C2CB] cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Resetuj</span>
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(COLOR_GRADE_PRESETS) as ColorGradePreset[]).map((key) => {
            const preset = COLOR_GRADE_PRESETS[key];
            const isActive = colorPreset === key;
            return (
              <button
                key={key}
                type="button"
                title={preset.description}
                aria-pressed={isActive}
                onClick={() => onSelectPreset(key)}
                className={`text-left p-2 rounded-lg transition-colors cursor-pointer border space-y-1.5 ${
                  isActive
                    ? 'bg-[#00C2CB]/15 border-[#00C2CB] text-white'
                    : 'bg-[#1D2026] border-white/[0.06] hover:border-white/20 text-[#F5F7FA]'
                }`}
              >
                <div
                  aria-hidden="true"
                  className={`h-2.5 w-full rounded-sm bg-gradient-to-r ${PRESET_SWATCHES[key]}`}
                />
                <div className="text-xs font-semibold truncate">{preset.name}</div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-3 pt-4 border-t border-white/[0.08]">
        <h3 className="text-xs font-semibold text-[#F5F7FA]">Regulacja precyzyjna</h3>
        <div className="space-y-3">
          {SLIDERS.map((s) => {
            const value = colorGrade[s.key];
            return (
              <div key={s.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor={`color-${s.key}`} className="text-[#A9B3C1]">
                    {s.label}
                  </label>
                  <span className="font-mono tabular-nums text-[11px] text-[#F5F7FA]">
                    {value}
                    {s.unit || ''}
                  </span>
                </div>
                <input
                  id={`color-${s.key}`}
                  type="range"
                  min={s.min}
                  max={s.max}
                  value={value}
                  onChange={(e) => onUpdateGrade({ [s.key]: parseInt(e.target.value, 10) })}
                  className="w-full cursor-pointer"
                />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
