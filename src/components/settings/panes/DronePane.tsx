"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Button, Card, SettingRow, Slider, Toggle } from "@/components/ui";
import { KeyCap } from "@/components/ui/prompts";
import { Icon } from "@/components/ui/icons";
import { suspendMenuNav } from "@/components/menu/useMenuNav";
import { keyLabel } from "@/lib/input/bindings";
import {
  DEFAULT_DRONE_KEYS,
  DEFAULT_DRONE_SETTINGS,
  DRONE_KEY_LABELS,
  DRONE_STICK_ACTIONS,
  DRONE_TOGGLE_ACTIONS,
  loadDroneSettings,
  saveDroneSettings,
  type DroneKeyAction,
  type DroneRates,
  type DroneSettings,
} from "@/lib/drone/drone-settings";

/** Time before key capture auto-cancels */
const CAPTURE_TIMEOUT_S = 10;

// ---------------------------------------------------------------------------
// Key binding row
// ---------------------------------------------------------------------------

function DroneKeyRow({
  action,
  code,
  capturing,
  onCapture,
  first,
}: {
  action: DroneKeyAction;
  code: string;
  capturing: boolean;
  onCapture: (action: DroneKeyAction) => void;
  first?: boolean;
}) {
  return (
    <SettingRow label={DRONE_KEY_LABELS[action]} navDefault={first}>
      <button
        className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-white/10 transition-colors"
        onClick={() => onCapture(action)}
      >
        {capturing ? (
          <span className="text-lc-cyan animate-pulse font-medium">Press a key…</span>
        ) : (
          <KeyCap>{keyLabel(code)}</KeyCap>
        )}
      </button>
    </SettingRow>
  );
}

// ---------------------------------------------------------------------------
// Rates/expo editor (one axis)
// ---------------------------------------------------------------------------

function RatesCard({
  title,
  rates,
  onChange,
}: {
  title: string;
  rates: DroneRates;
  onChange: (r: DroneRates) => void;
}) {
  return (
    <Card title={title}>
      <SettingRow label="RC Rate" hint={`Centre sensitivity: ${rates.rcRate.toFixed(2)}`}>
        <Slider
          min={0.1}
          max={2.5}
          step={0.05}
          value={rates.rcRate}
          onChange={(v) => onChange({ ...rates, rcRate: v })}
        />
      </SettingRow>
      <SettingRow label="Super Rate" hint={`Max rate multiplier: ${rates.superRate.toFixed(2)}`}>
        <Slider
          min={0}
          max={1.5}
          step={0.05}
          value={rates.superRate}
          onChange={(v) => onChange({ ...rates, superRate: v })}
        />
      </SettingRow>
      <SettingRow label="Expo" hint={`Centre softening: ${rates.expo.toFixed(2)}`}>
        <Slider
          min={0}
          max={0.9}
          step={0.05}
          value={rates.expo}
          onChange={(v) => onChange({ ...rates, expo: v })}
        />
      </SettingRow>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Main Drone Controls Tab
// ---------------------------------------------------------------------------

export function DroneTab() {
  const [settings, setSettings] = useState<DroneSettings>(loadDroneSettings);
  const [capture, setCapture] = useState<DroneKeyAction | null>(null);

  const save = useCallback(
    (next: DroneSettings) => {
      setSettings(next);
      saveDroneSettings(next);
    },
    [],
  );

  const updateKeys = useCallback(
    (action: DroneKeyAction, code: string) => {
      const keys = { ...settings.keys };
      // If this key is already bound to another action, swap them
      const existing = (Object.entries(keys) as [DroneKeyAction, string][]).find(
        ([a, c]) => c === code && a !== action,
      );
      if (existing) {
        keys[existing[0]] = keys[action]; // give old action the displaced key
      }
      keys[action] = code;
      save({ ...settings, keys });
    },
    [settings, save],
  );

  // Key capture listener (capture-phase, like KeyboardStep.tsx)
  useEffect(() => {
    if (!capture) return;
    const resume = suspendMenuNav();
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") {
        setCapture(null);
        return;
      }
      updateKeys(capture, e.code);
      setCapture(null);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    const timeout = window.setTimeout(() => setCapture(null), CAPTURE_TIMEOUT_S * 1000);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("keydown", onKey, { capture: true });
      window.setTimeout(resume, 0);
    };
  }, [capture, updateKeys]);

  return (
    <>
      {/* ---- Keyboard Bindings: Sticks ---- */}
      <Card
        title="Drone Stick Keys"
        action={
          <Button variant="ghost" size="sm" icon={<Icon name="reset" />} onClick={() => save({ ...settings, keys: { ...DEFAULT_DRONE_KEYS } })}>
            Reset
          </Button>
        }
      >
        {DRONE_STICK_ACTIONS.map((action, i) => (
          <DroneKeyRow
            key={action}
            action={action}
            code={settings.keys[action]}
            capturing={capture === action}
            onCapture={setCapture}
            first={i === 0}
          />
        ))}
      </Card>

      {/* ---- Keyboard Bindings: Toggles ---- */}
      <Card title="Drone Action Keys">
        {DRONE_TOGGLE_ACTIONS.map((action) => (
          <DroneKeyRow
            key={action}
            action={action}
            code={settings.keys[action]}
            capturing={capture === action}
            onCapture={setCapture}
          />
        ))}
      </Card>

      {/* ---- Gamepad / Radio Tuning ---- */}
      <Card title="Gamepad / Radio">
        <SettingRow label="Deadzone" hint={`${(settings.gamepad.deadzone * 100).toFixed(0)}%`}>
          <Slider
            min={0}
            max={0.3}
            step={0.01}
            value={settings.gamepad.deadzone}
            onChange={(v) =>
              save({ ...settings, gamepad: { ...settings.gamepad, deadzone: v } })
            }
          />
        </SettingRow>
        <SettingRow label="Throttle Expo" hint={`${(settings.gamepad.throttleExpo * 100).toFixed(0)}%`}>
          <Slider
            min={0}
            max={0.9}
            step={0.05}
            value={settings.gamepad.throttleExpo}
            onChange={(v) =>
              save({ ...settings, gamepad: { ...settings.gamepad, throttleExpo: v } })
            }
          />
        </SettingRow>
      </Card>

      {/* ---- Per-axis rates (Betaflight-style) ---- */}
      <RatesCard
        title="Roll Rates"
        rates={settings.gamepad.roll}
        onChange={(r) =>
          save({ ...settings, gamepad: { ...settings.gamepad, roll: r } })
        }
      />
      <RatesCard
        title="Pitch Rates"
        rates={settings.gamepad.pitch}
        onChange={(r) =>
          save({ ...settings, gamepad: { ...settings.gamepad, pitch: r } })
        }
      />
      <RatesCard
        title="Yaw Rates"
        rates={settings.gamepad.yaw}
        onChange={(r) =>
          save({ ...settings, gamepad: { ...settings.gamepad, yaw: r } })
        }
      />

      {/* ---- FPV Camera ---- */}
      <Card title="FPV Camera">
        <SettingRow label="Camera Tilt" hint={`${settings.camera.tiltDeg}°`}>
          <Slider
            min={0}
            max={55}
            step={1}
            value={settings.camera.tiltDeg}
            onChange={(v) =>
              save({ ...settings, camera: { ...settings.camera, tiltDeg: v } })
            }
          />
        </SettingRow>
        <SettingRow label="Field of View" hint={`${settings.camera.fovDeg}°`}>
          <Slider
            min={60}
            max={170}
            step={5}
            value={settings.camera.fovDeg}
            onChange={(v) =>
              save({ ...settings, camera: { ...settings.camera, fovDeg: v } })
            }
          />
        </SettingRow>
      </Card>

      {/* ---- Flight Behaviour ---- */}
      <Card title="Flight Behaviour">
        <SettingRow label="Keyboard → Angle mode" hint="Self-levelling when using keyboard">
          <Toggle
            checked={settings.flight.keyboardAngleMode}
            onChange={(v) =>
              save({ ...settings, flight: { ...settings.flight, keyboardAngleMode: v } })
            }
          />
        </SettingRow>
        <SettingRow label="Radio → Angle mode" hint="Self-levelling when radio detected">
          <Toggle
            checked={settings.flight.radioAngleMode}
            onChange={(v) =>
              save({ ...settings, flight: { ...settings.flight, radioAngleMode: v } })
            }
          />
        </SettingRow>
        <SettingRow label="Key Throttle Rate" hint={`${settings.flight.keyThrottleRate.toFixed(2)}/s`}>
          <Slider
            min={0.1}
            max={2.0}
            step={0.05}
            value={settings.flight.keyThrottleRate}
            onChange={(v) =>
              save({ ...settings, flight: { ...settings.flight, keyThrottleRate: v } })
            }
          />
        </SettingRow>
        <SettingRow label="Stick Smoothing" hint={`${(settings.flight.keyStickSmoothing * 1000).toFixed(0)} ms`}>
          <Slider
            min={0.02}
            max={0.3}
            step={0.01}
            value={settings.flight.keyStickSmoothing}
            onChange={(v) =>
              save({ ...settings, flight: { ...settings.flight, keyStickSmoothing: v } })
            }
          />
        </SettingRow>
      </Card>

      {/* ---- Reset All ---- */}
      <Card title="Reset">
        <SettingRow label="Reset all drone settings to defaults">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => save({ ...DEFAULT_DRONE_SETTINGS })}
          >
            Reset All
          </Button>
        </SettingRow>
      </Card>
    </>
  );
}
