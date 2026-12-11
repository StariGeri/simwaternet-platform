# The namespace of the system and its secrets. The workloads themselves are
# Kubernetes manifests (infra/k8s), rolled out by `make release-*`.

resource "kubernetes_namespace_v1" "simiem" {
  metadata {
    name   = "simiem"
    labels = { "app.kubernetes.io/part-of" = "simiem" }
  }

  # Deleting the namespace deletes the system with its volumes and its
  # gateway, whose load balancer goes with it. That needs the add-ons still
  # running: KEDA releases the worker autoscaler, Envoy Gateway removes the
  # load balancer. So the namespace is deleted first.
  depends_on = [
    helm_release.metrics_server,
    helm_release.keda,
    helm_release.envoy_gateway,
    helm_release.cert_manager,
  ]

  timeouts {
    delete = "15m"
  }
}

# Secrets are created once and never changed afterwards (ignore_changes): the
# database password is written into the data volume when the database is
# first started, and a new signing key would end every session. They live in
# the cluster and in the Terraform state, nowhere else.

resource "random_password" "postgres" {
  length  = 48
  special = false
}

resource "kubernetes_secret_v1" "db_credentials" {
  metadata {
    name      = "db-credentials"
    namespace = kubernetes_namespace_v1.simiem.metadata[0].name
  }
  data = {
    POSTGRES_PASSWORD = random_password.postgres.result
  }
  lifecycle {
    ignore_changes = [data]
  }
}

# The key pair the auth service signs tokens with and the gateway checks them
# with.
resource "tls_private_key" "jwt" {
  algorithm = "RSA"
  rsa_bits  = 2048
}

resource "kubernetes_secret_v1" "jwt_keys" {
  metadata {
    name      = "jwt-keys"
    namespace = kubernetes_namespace_v1.simiem.metadata[0].name
  }
  data = {
    JWT_PRIVATE_KEY = tls_private_key.jwt.private_key_pem_pkcs8
    JWT_PUBLIC_KEY  = tls_private_key.jwt.public_key_pem
  }
  lifecycle {
    ignore_changes = [data]
  }
}

# The administrator account the auth service keeps in place. On a local
# cluster it is the development account the tests log in with; anywhere else
# the password is random.
resource "random_password" "admin" {
  length  = 24
  special = false
}

resource "kubernetes_secret_v1" "admin_credentials" {
  metadata {
    name      = "admin-credentials"
    namespace = kubernetes_namespace_v1.simiem.metadata[0].name
  }
  data = {
    ADMIN_EMAIL    = var.admin_email
    ADMIN_PASSWORD = local.local ? "admin123" : random_password.admin.result
  }
  lifecycle {
    ignore_changes = [data]
  }
}

# The logins of the demo accounts, one for each role below the administrator.
# Terraform only decides their credentials; infra/k8s/demo.py creates the
# accounts, with cities, shares and simulations, through the API.
resource "random_password" "demo" {
  for_each = toset(["operator", "viewer"])

  length  = 24
  special = false
}

resource "kubernetes_secret_v1" "demo_accounts" {
  metadata {
    name      = "demo-accounts"
    namespace = kubernetes_namespace_v1.simiem.metadata[0].name
  }
  data = {
    OPERATOR_EMAIL    = var.demo_emails.operator
    OPERATOR_PASSWORD = local.local ? "operator123" : random_password.demo["operator"].result
    VIEWER_EMAIL      = var.demo_emails.viewer
    VIEWER_PASSWORD   = local.local ? "viewer123" : random_password.demo["viewer"].result
  }
  lifecycle {
    ignore_changes = [data]
  }
}
