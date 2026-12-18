# Audio mixer from explainer-video

`mix_master.py` and `synth_audio.py` are copied unchanged from https://github.com/kaomei/explainer-video
(commit 0312113, `core/audio/`), MIT licence, in `LICENSE`. Keep that file with them.

Used when a project has no tracks in `projects/<slug>/music/`: they make the synthesized music bed and master the
mix to -14 LUFS. Projects with tracks use `tools/assemble/music.py`.
