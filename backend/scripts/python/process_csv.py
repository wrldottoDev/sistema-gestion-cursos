#!/usr/bin/env python3
"""Lee un CSV de carga masiva de catálogos y lo entrega como JSON (RF-017, PV-06).

Uso: process_csv.py <ruta> <encabezados separados por coma> <encabezados obligatorios>
Solo usa la biblioteca estándar. Acepta UTF-8 con o sin BOM y separador coma (RF-017 CA1).
Salida (stdout): {"rows": [{"row": 2, "values": ["...", "..."]}], "errors": [...]}
Cada error es {"row", "column" (índice o null), "code", "params"}. `row` cuenta registros
desde 1 (la fila de encabezados es la 1). Node.js vuelve a validar cada fila antes de guardar.
"""
import csv
import io
import json
import sys


def error(row, code, column=None, **params):
    return {"row": row, "column": column, "code": code, "params": params}


def read_records(path):
    """Devuelve (registros, error). El archivo debe ser texto UTF-8 con CSV bien formado."""
    with open(path, "rb") as file:
        raw = file.read()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return [], error(1, "invalid_format", format="utf-8")
    if "\x00" in text:
        return [], error(1, "invalid_format", format="csv")
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    records = []
    try:
        for record in reader:
            records.append(record)
    except csv.Error:
        return [], error(len(records) + 1, "invalid_format", format="csv")
    return records, None


def process(path, headers, required):
    records, failure = read_records(path)
    if failure:
        return {"rows": [], "errors": [failure]}

    actual = [cell.strip().lower() for cell in records[0]] if records else []
    if actual != headers:
        # RF-017 CA2: con encabezados distintos se rechaza todo sin revisar las filas.
        failure = error(1, "invalid_format", format="csv_header", expected=headers, actual=actual)
        return {"rows": [], "errors": [failure]}

    rows, errors = [], []
    for number, record in enumerate(records[1:], start=2):
        values = [cell.strip() for cell in record]
        if not any(values):
            continue  # línea en blanco
        if len(values) != len(headers):
            errors.append(error(number, "invalid_format", format="csv_columns", expected=len(headers)))
            continue
        for column, header in enumerate(headers):
            if header in required and not values[column]:
                errors.append(error(number, "required", column))
        rows.append({"row": number, "values": values})
    return {"rows": rows, "errors": errors}


def main(argv):
    if len(argv) != 4:
        return 2
    path, headers, required = argv[1], argv[2].split(","), [h for h in argv[3].split(",") if h]
    json.dump(process(path, headers, required), sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
