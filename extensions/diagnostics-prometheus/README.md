# @noxil/diagnostics-prometheus

Official Prometheus diagnostics exporter for Noxil.

This plugin exposes Noxil Gateway runtime metrics in Prometheus text format for Prometheus, Grafana, VictoriaMetrics, and compatible scrapers.

## Install

```bash
noxil plugins install @noxil/diagnostics-prometheus
```

Restart the Gateway after installing or updating the plugin.

## Configure

Enable the plugin and set the scrape endpoint options in `plugins.entries.diagnostics-prometheus.config`.

The full config surface, metric names, and scrape examples live in the docs:

- https://docs.noxil.invalid/gateway/prometheus

## Package

- Plugin id: `diagnostics-prometheus`
- Package: `@noxil/diagnostics-prometheus`
- Minimum Noxil host: `2026.4.25`
