// 소리 장치 고르기 (웹·윈도우). 고른 입력은 튜너·Rig·녹음이, 고른 출력은 앱의 모든 소리가 같이 씀
import { useCallback, useEffect, useState } from 'react';
import { findDevice, type AudioDevice } from './inputChoice';
import type { Devices } from './useDevices';
import { chooseInput, chosenInput, listInputs, onInputsChange, openMic } from './webInput';
import { chooseOutput, chosenOutput, listOutputs, onOutputChange, OUTPUT_SUPPORTED } from './webOutput';

export const AUTO = 'auto';
type Side = { list: AudioDevice[]; chosen: AudioDevice | null };
const NONE: Side = { list: [], chosen: null };

export function useDevices(): Devices | null {
  const [ins, setIns] = useState(NONE);
  const [outs, setOuts] = useState(NONE);
  const refresh = useCallback(async () => {
    const [il, ic, ol, oc] = await Promise.all([listInputs(), chosenInput(), listOutputs(), chosenOutput()]);
    setIns({ list: il, chosen: ic });
    setOuts({ list: ol, chosen: oc });
  }, []);
  useEffect(() => {
    const f = () => { refresh().catch(() => {}); };
    f();
    const offs = [onInputsChange(f), onOutputChange(f)];
    return () => offs.forEach((off) => off());
  }, [refresh]);
  const find = async () => {
    try {
      (await openMic()).stream.getTracks().forEach((tr) => tr.stop());
      await refresh();
      return true;
    } catch {
      return false;
    }
  };
  return {
    inputs: ins.list, input: findDevice(ins.list, ins.chosen)?.id ?? AUTO,
    chooseInput: (id) => chooseInput(ins.list.find((d) => d.id === id) ?? null),
    outputs: OUTPUT_SUPPORTED ? outs.list : null, output: findDevice(outs.list, outs.chosen)?.id ?? AUTO,
    chooseOutput: (id) => { chooseOutput(outs.list.find((d) => d.id === id) ?? null); },
    find,
  };
}
