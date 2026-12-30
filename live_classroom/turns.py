"""Pipecat handles audio onset independently from the recognizer's final transcript."""
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams, VADState


class Detector:
    def __init__(self):
        self.vad=SileroVADAnalyzer(params=VADParams(start_secs=.128, stop_secs=.32))
        self.vad.set_sample_rate(16000)
        self.talking=False

    async def start(self, pcm):
        state=await self.vad.analyze_audio(pcm)
        new=state==VADState.SPEAKING and not self.talking
        if state in (VADState.QUIET,VADState.SPEAKING):
            self.talking=state==VADState.SPEAKING
        return new
