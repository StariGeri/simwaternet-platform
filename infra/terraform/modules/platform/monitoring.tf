# Prometheus collects the figures, Grafana shows them, Alertmanager holds the
# alerts that fire: the kube-prometheus-stack chart, with this system's
# dashboard, alerts and scrape targets next to it. Only with var.monitoring.

locals {
  monitoring = var.monitoring ? 1 : 0
}

# Owned here rather than by the chart, so that removing the monitoring also
# removes Prometheus' volume.
resource "kubernetes_namespace_v1" "monitoring" {
  count = local.monitoring

  metadata {
    name = "monitoring"
  }
}

# Grafana has no public address and a random password (user: admin).
resource "random_password" "grafana" {
  count = local.monitoring

  length  = 24
  special = false
}

resource "kubernetes_secret_v1" "grafana_admin" {
  count = local.monitoring

  metadata {
    name      = "grafana-admin"
    namespace = kubernetes_namespace_v1.monitoring[0].metadata[0].name
  }
  data = {
    admin-user     = "admin"
    admin-password = random_password.grafana[0].result
  }
  lifecycle {
    ignore_changes = [data]
  }
}

resource "helm_release" "monitoring" {
  count = local.monitoring

  name       = "monitoring"
  namespace  = kubernetes_namespace_v1.monitoring[0].metadata[0].name
  repository = "https://prometheus-community.github.io/helm-charts"
  chart      = "kube-prometheus-stack"
  version    = "93.2.2"
  timeout    = 900

  # On one machine without the reservations meant for the cloud's nodes.
  values = concat(
    [file("${path.module}/monitoring/values.yaml")],
    local.local ? [file("${path.module}/monitoring/values-local.yaml")] : [],
  )

  # It watches the add-ons (the proxies of the public entry, KEDA), and the
  # system's secret has to exist before Grafana starts.
  depends_on = [
    helm_release.keda,
    helm_release.envoy_gateway,
    kubernetes_secret_v1.grafana_admin,
  ]
}

# What the chart does not know about: where this system's figures come from
# (monitors.yaml) and its alerts (alerts.yaml).
locals {
  monitoring_objects = {
    for object in concat(
      provider::kubernetes::manifest_decode_multi(file("${path.module}/monitoring/monitors.yaml")),
      provider::kubernetes::manifest_decode_multi(file("${path.module}/monitoring/alerts.yaml")),
    ) : "${object.kind}/${object.metadata.name}" => yamlencode(object) if var.monitoring
  }
}

resource "kubectl_manifest" "monitoring" {
  for_each = local.monitoring_objects

  yaml_body          = each.value
  override_namespace = "monitoring"

  depends_on = [helm_release.monitoring]
}

# Grafana loads every ConfigMap with this label as a dashboard.
resource "kubernetes_config_map_v1" "dashboard" {
  count = local.monitoring

  metadata {
    name      = "simiem-dashboard"
    namespace = kubernetes_namespace_v1.monitoring[0].metadata[0].name
    labels    = { grafana_dashboard = "1" }
  }
  data = {
    "simiem.json" = file("${path.module}/monitoring/dashboard.json")
  }
}
