# Clean up

Delete resources in this order. Later items depend on earlier ones being gone, and the Auto Scaling groups will relaunch instances if they are not deleted first.

1. **Auto Scaling groups:** `AppTierASG`, `WebServerASG`
2. **Load balancers**, then **target groups**
3. **Launch templates**
4. **AMIs** (deregister), then their **snapshots**
5. **EC2 instances** you configured by hand
6. **Aurora:** turn off deletion protection, then delete the reader, the writer and the cluster. Delete the DB subnet group and any manual snapshots
7. **NAT gateways**, then release both **Elastic IPs** once the gateways are deleted
8. **VPC:** deleting it also removes its subnets, route tables, security groups and Internet Gateway
9. **CloudWatch:** alarms, dashboard and log groups
10. **EventBridge rule** and **SNS topic**
11. **CloudTrail trail**
12. **S3 buckets:** empty each one, then delete it
13. **IAM roles:** `ThreeTier-IAMRole` and the flow logs role
14. **Secret:** the console keeps a deleted secret for at least 7 days. To remove it at once:

```bash
aws secretsmanager delete-secret \
  --secret-id threetierapp/aurora/credentials \
  --force-delete-without-recovery
```

> **GuardDuty and CloudTrail:** only turn these off if you turned them on for this project. In a shared account, other teams may rely on them.

A day later, check the Billing console for anything still running. NAT gateways, Elastic IPs and Aurora snapshots are the usual leftovers.
