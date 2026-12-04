# Build optional pinned FP32 and dynamic-linear INT8 recognizers in an isolated stage. No PyTorch
# or source checkpoint is copied into the production image.
FROM python:3.11-slim AS facelivtv2-builder
ARG INCLUDE_FACELIVTV2=true
ENV PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
WORKDIR /build
COPY experiments/prepare_facelivtv2.py ./prepare_facelivtv2.py
COPY experiments/FACELIVTV2_NOTICE.txt ./FACELIVTV2_NOTICE.txt
RUN mkdir -p /export && if [ "$INCLUDE_FACELIVTV2" = "true" ]; then \
      apt-get update && apt-get install -y --no-install-recommends git ca-certificates libgomp1 && \
      pip install --index-url https://download.pytorch.org/whl/cpu torch==2.10.0 torchvision==0.25.0 && \
      pip install numpy==2.2.6 onnx==1.18.0 onnxruntime==1.22.0 timm==1.0.22 && \
      git init /build/source && git -C /build/source remote add origin https://github.com/novendrastywn/FaceLiVT.git && \
      git -C /build/source fetch --depth=1 origin 1528c71b9180df6d85353c2591856be9a1a1a2e9 && git -C /build/source checkout --detach FETCH_HEAD && \
      python -c "from urllib.request import urlretrieve; urlretrieve('https://huggingface.co/novendrastywn/FaceLiVT/resolve/900b1c6bc021a54da898f9c382bd827a03bece0a/facelivtv2-m.pt','/build/facelivtv2-m.pt')" && \
      python /build/prepare_facelivtv2.py --source /build/source --source-commit 1528c71b9180df6d85353c2591856be9a1a1a2e9 --checkpoint /build/facelivtv2-m.pt --checkpoint-sha256 b556d40df7a442e7300a8b00a115ca3b0074eb7585c6d691e71b52a96d27733b --out /export --export-only --threads 3 && \
      cp /build/source/LICENSE /export/FaceLiVT-source-LICENSE && cp /build/FACELIVTV2_NOTICE.txt /export/; \
    fi

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    MKL_NUM_THREADS=1 \
    NUMEXPR_NUM_THREADS=1 \
    ORT_NUM_THREADS=3 \
    MODEL_PRECISION=fp32

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
    libgomp1 \
    libglib2.0-0 \
    libgl1 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libxcb1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt ./
RUN pip install --upgrade pip && pip install -r requirements.txt

RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /models \
    && chown -R appuser:appuser /app /models

COPY --from=facelivtv2-builder /export/ /opt/face-models/
COPY app ./app
COPY experiments/prepare_facelivtv2.py experiments/benchmark_runtime.py ./experiments/
RUN chown -R appuser:appuser /app

USER appuser
EXPOSE 8010

# Give the model enough time to load/download on a cold boot, then continuously
# expose a real container health signal to EasyPanel/Docker.
HEALTHCHECK --interval=30s --timeout=8s --start-period=120s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8010/health', timeout=5).read()" || exit 1

# One process. The app keeps a small internal worker pool so face detection stays
# low-pressure even while the Nest API uses multiple PM2 workers.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8010", "--workers", "1", "--backlog", "128", "--timeout-keep-alive", "20"]
