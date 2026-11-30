# occt-import-js 0.0.23, patched for assembly colours

Upstream occt-import-js 0.0.23 (https://github.com/kovacsv/occt-import-js, commit of 2024-12-03)
with OpenCascade at d2abb6d844231cb8f29be6894440874a4700e4a5, built with Emscripten 3.1.69
(`emcmake cmake -G Ninja -DCMAKE_BUILD_TYPE=Release`, then `ninja`).

`instance-colors.patch` is the only change, to `occt-import-js/src/importer-xcaf.cpp`: upstream
looked up colours on the located faces of assembly instances, which never match the prototype's
sub-shape labels, so every instanced part (every KiCad footprint, silkscreen and soldermask layer)
came out without colour. The patch collects styles with `XCAFPrs::CollectStyleSettings`, as
OpenCascade's own viewer does. Colours are returned in linear RGB, as upstream; the worker converts
them to sRGB.

OpenCascade is LGPL 2.1 with the OCCT exception (license.occt.txt); occt-import-js is LGPL 2.1
(license.occt-import-js.txt). The patch above is the complete modification to their source.
