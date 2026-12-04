# FaceLiVTv2-M CPU evaluation (isolated)

This is an offline experiment. It does not change the production image-model,
backend configuration, Qdrant, identity centroids, or gallery data. It must not
be connected to the current buffalo_s index: equal embedding dimensionality
does not imply compatibility. A production migration needs a separate model
namespace for BOTH vector storage and derived MongoDB group/identity data,
a rebuild, validated thresholds, and commercial-weight license review.

Sources:
- https://github.com/novendrastywn/FaceLiVT (review and pin a commit)
- https://huggingface.co/novendrastywn/FaceLiVT (facelivtv2-m.pt)
- https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html

The official model card declares CC BY-SA 4.0; check all weight/training-data
rights and attribution requirements independently before commercial deployment.

Install CPU PyTorch, torchvision, timm, numpy, onnx and onnxruntime in an
isolated environment. Do not add PyTorch to the production container.

Run prepare_facelivtv2.py --help for the arguments. Specify the exact reviewed
source revision, publisher checkpoint SHA256, and a fresh output directory.
By default the converter quantizes linear operators dynamically (partial INT8).
For static QDQ convolution/linear INT8, provide an appropriately authorized
representative float32 RGB NCHW [-1,1] .npy calibration array, at least 32
samples. Quantization still needs real accuracy evaluation and CPU measurement.
Neither mode is marked production-ready. The script does not ingest gallery
images or query identities. It checks numerical output and benchmarks synthetic
tensors at batches of 1, 8 and 10 on a maximum of three CPU threads.

Results are in benchmark.json. The throughput is per input crop, NOT full-size
photo or indexing throughput. CPU architecture affects quantization performance.

The existing service already batches recognition crops (default 8), keeping
one image scan in flight. Do not increase simultaneous full-image scans to
8-10 without testing download bandwidth, resident memory, cancellation and
backpressure. Full-resolution detection remains distinct from recognition.

## Runtime export

The optional Docker builder calls the same script with --export-only and
the pinned official FaceLiVTv2-M checkpoint/source. It validates the fused
FP32 and dynamic-linear INT8 ONNX graphs and adds distinct runtime model
contracts. Static INT8 remains experimental and is not packaged. Use the
model/precision-switch procedure in the
parent README, not the experimental benchmark graph, for runtime testing.
