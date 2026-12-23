# Azure UAT hosting check — 21 December 2026

## Phase 2 follow-up (22 December 2026)

**Phase 2 complete.** In Azure for Students, I registered only `Microsoft.Compute` and verified that the Resource providers page shows **Registered**. Azure Quotas reported the limits below for Indonesia Central. No quota increase was requested and no VM was created or reserved.

| Indonesia Central quota | Used | Limit | Remaining after one B2als_v2 |
| --- | ---: | ---: | ---: |
| Standard Basv2 Family vCPUs | 0 | 10 | 8 |
| Total Regional vCPUs | 0 | 6 | 4 |

The 2-vCPU candidate fits both limits. The portal reported no permission to adjust quotas. No adjustment is needed for this VM. [Quota does not reserve capacity](https://learn.microsoft.com/en-us/azure/virtual-machines/quotas).

**Verified in the signed-in VM form** — Azure for Students accepted **Standard_B2als_v2** in **Indonesia Central** with **Ubuntu Server 24.04 LTS x64 Gen2** and **No infrastructure redundancy required**. The size picker returned one selectable match at US$31.24/month for compute and the Basics page accepted it without a size warning. The form was left unsubmitted.

Use 4 GiB as a starting point for light UAT. Check memory with both Gunicorn workers, the FAQ model and PostgreSQL active before inviting testers. The 1 GiB B2ats_v2 is too small as a planning target for this stack.

The Microsoft Retail Prices API returned the following Linux rates on 22 December. The monthly estimates include a 64 GiB E6 LRS disk at $4.80 and one Standard IPv4 address at $0.005/hour for 730 hours.

| Region | VM size | vCPUs / RAM | Compute per hour | 730 compute hours | 176 compute hours |
| --- | --- | --- | ---: | ---: | ---: |
| Indonesia Central | Standard_B2als_v2 | 2 / 4 GiB | $0.0428 | $39.69 | $15.98 |
| Korea Central | Standard_B2als_v2 | 2 / 4 GiB | $0.0468 | $42.61 | $16.69 |
| Indonesia Central | Standard_B2ls_v2 | 2 / 4 GiB | $0.0475 | $43.13 | $16.81 |
| Indonesia Central | Standard_B2as_v2 | 2 / 8 GiB | $0.0855 | $70.87 | $23.50 |

Before phase 7, confirm faculty approval for hosting outside Malaysia and the UAT budget. Check actual allocation at deployment. Restrict SSH to approved sources before submission. The default VM form offered SSH from any IP. Use the [UAT deployment instructions](../deploy/uat/README.md) with separate hosted credentials and a trusted certificate.

## Initial check (21 December 2026)

## Verified in Azure for Students

The Education overview showed US$100 remaining, expiring 21 December 2027. The subscription's **Allowed resource deployment regions** policy listed Japan East, Indonesia Central, Korea Central, East Asia and India South Central. Malaysia West and Southeast Asia (Singapore) were outside the policy.

## Planning estimates

Monthly US dollar estimates use 730 hours of Linux pay-as-you-go compute, one 64 GiB Standard SSD E6 LRS and a regional Standard static public IPv4 address. These are public rates before allowances, disk operations, backups, chargeable traffic and any other services. They do not establish subscription quota or deployment capacity.

| Allowed region | 2 vCPU, 4 GiB VM | Compute per hour | Estimated monthly total |
| --- | --- | ---: | ---: |
| Indonesia Central | Standard_B2als_v2 | $0.0428 | $39.69 |
| Korea Central | Standard_B2als_v2 | $0.0468 | $42.61 |
| Japan East | Standard_B2als_v2 | $0.0490 | $44.22 |
| East Asia | Standard_B2als_v2 | $0.0526 | $46.85 |
| India South Central | Standard_D2als_v6 | $0.0804 | $67.62 |

The B2als v2 price was absent for India South Central, so the comparison uses a different family there. The monthly disk estimate is $4.80 ($5.28 in India South Central) and the IP estimate is $3.65. In Indonesia Central, 176 compute hours with deallocation outside testing would cost about $15.98 including the same disk and IP. Scheduled jobs stop while the VM is deallocated.

## Original portal check

Check **Ubuntu Server 24.04 LTS x64 Gen2** and **Standard_B2als_v2** in Indonesia Central first, then Korea Central. The preview accepted Indonesia Central but the size list stalled. The standard form did not return Indonesia Central during the lookup. Korea Central displayed the default D2s v5. Azure reported connectivity trouble, and the target size, quota and actual capacity remain unverified. No region or VM choice is final. The local C drive had about 47 MB free at the time of checking.

Sources include the signed-in Azure Education overview and Policy assignment, [Microsoft retail prices API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices), [Basv2 sizes](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/basv2-series) and [VM billing states](https://learn.microsoft.com/en-us/azure/virtual-machines/states-billing).
