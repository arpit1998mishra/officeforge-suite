# OfficeForge Suite conversion engine - by Arpit Mishra (https://arpitmishra.online)
FROM python:3.12-slim

# LibreOffice for Office conversions, Tesseract for OCR, QPDF for repair.
# Add more OCR languages with extra tesseract-ocr-<code> packages.
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-draw \
      tesseract-ocr tesseract-ocr-eng tesseract-ocr-ara tesseract-ocr-hin \
      qpdf fonts-dejavu fonts-liberation fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app

RUN useradd --create-home forge
USER forge
ENV HOME=/home/forge OFFICEFORGE_MAX_MB=100
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
