# Amsterdam. The measurements in measurements/ were taken in Frankfurt
# (fra1), which had no capacity left for the node size below on 2026-12-07.
region             = "ams3"
kubernetes_version = "1.36.6-do.1"

# A node of this size offers 1.9 cores to pods, of which the cluster's own
# pods on every node take 0.4. The maximum follows from what the autoscalers
# may ask for at once: every service at its four copies reserves 5.6 cores,
# the eight workers 4, the databases 1.3, and the monitoring a little.
#
# Pods are not liquid: a worker reserves half a core, so a node holds two of
# them and the 0.5 core that is left over fits no third. With eight nodes the
# eighth worker found a place only when everything else happened to be packed
# perfectly, and in two of three measured runs it did not start. Nine nodes
# leave room for it.
node_size = "s-2vcpu-4gb"
nodes_min = 2
nodes_max = 9

# "basic" is the smallest tier with room for two releases of the images (one
# release is about 500 MB, all in one repository): "starter" stops at 500 MB.
registry_name   = "simiem-registry"
registry_tier   = "basic"
registry_region = "fra1"
