# UAT sample data

Fills an empty UAT system with the sample people and records shown on Campus. Every name, phone number and NRIC is made up. The FAQ answers come from the office's own FAQ.

Load it before **28 February 2027**. The data belongs to Semester I 2026/2027, and its dates move with the day you load it.

## What it adds

- 38 accounts with `.uat` addresses (2 office staff, 3 coordinators, 9 lecturers and 24 students), each with a new random password
- An active semester with a published calendar and submission windows
- 54 FAQ questions, student files and four submissions
- Supervisor applications at each stage, and five students with a supervisor and a panel member
- RP1 supervisor and panel rubrics. Marks periods and marks are not included

## Office documents

17 office documents are kept out of Git because this repository is public. Ask Kian Xiang for `office-files.zip`. Without it the data still loads, but without these documents and the two FAQ reference documents.

```powershell
scp -i $Key office-files.zip "azureuser@${VmIp}:office-files.zip"
```

```bash
sudo apt-get install -y unzip
sudo unzip ~/office-files.zip -d /srv/fsktm/deploy/uat/data
sudo chmod -R a+rX /srv/fsktm/deploy/uat/data
```

## Load the data

Do this after the five services are running and before the Office adds any account. A technical administrator account may already exist. The script stops if it finds other accounts or records, or if it is not the UAT system. No email is sent while it loads.

Trial run, which saves nothing:

```bash
cd /srv/fsktm/deploy/uat
sudo docker compose run --rm -T -v /srv/fsktm/deploy:/deploy:ro django python /deploy/uat/data/load.py
```

Save it, then prepare the FAQ search:

```bash
sudo sh -c 'umask 077; docker compose run --rm -T -v /srv/fsktm/deploy:/deploy:ro django python /deploy/uat/data/load.py --save > ".env.accounts-$(date +%H%M%S).md"'
sudo docker compose exec -T django python manage.py rebuild_faq_index
sudo sh -c 'cat .env.accounts-*.md'
```

If the FAQ command shows `429 Too Many Requests`, the search model could not be downloaded at that moment. Run the command again later. Until then the chatbot uses keyword search.

The accounts file is the only copy of the passwords. Keep it private and never commit it.

## After loading

- Email alerts are off for the sample accounts because their addresses cannot receive mail. Activation and password reset emails are still sent, so use a real inbox to test those.
- `Student Import Sample.xlsx` is for testing the Student Registry import. Four rows are ready, one has no name and one has a wrong NRIC. Hold the invitations when creating these accounts.
- To start again, restore a backup taken before loading. Take one first if the system holds anything you need.
