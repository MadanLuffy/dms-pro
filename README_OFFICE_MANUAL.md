# e-Office Document Management System (e-DMS)

Enterprise Document Management & e-File Noting System (e-DMS) for Organizations and Enterprises.

---

## ⚡ 1-Minute Quick Start for Office Staff

### 1. How to Start the System
On the main office computer:
1. Double-click the file: **`Start_DMS.bat`** (or `Start_KMF_DMS.bat`)
2. The system starts automatically and opens your web browser at:
   ```
   http://localhost:5188
   ```
3. To access from **other computers** in the office LAN / WiFi:
   - Find the host computer's IP address (e.g. `192.168.1.100`).
   - On other PCs, open Google Chrome and visit:
     ```
     http://192.168.1.100:5188
     ```

### 2. How to Back Up Documents & Database
To keep all files completely safe:
1. Double-click: **`Backup_DMS.bat`**
2. It creates a safe timestamped copy of the database and all uploaded files in the `backups\` folder.
3. You can also copy that folder to an external USB pen drive or external hard disk.

### 3. Writing File Notes
- **Save Draft** stores a private Yellow note. Only its author can view, edit, or delete it.
- **Edit / Confirm** lets the author revise a draft, then **Confirm Note & Send** locks it as a Green note and routes the file to the selected officer.
- Confirmed notes are immutable. The system stores a SHA-256 integrity hash for newly confirmed notes.
- **Create File** submits the file. Any initial note entered there is treated as a confirmed Green note; use **Save Draft** from the file workspace when it should remain private and editable.
- Note attachments stay with their note and do not appear in the main correspondence/document list.

---

## 🏢 Enterprise Departments Pre-Configured

| Code | Department Name (English & Kannada) |
| :--- | :--- |
| **ACCOUNTS** | Accounts & Finance (ಲೆಕ್ಕಪತ್ರ ಮತ್ತು ಹಣಕಾಸು) |
| **PURCHASE** | Purchase & Stores (ಖರೀದಿ ಮತ್ತು ದಾಸ್ತಾನು) |
| **PRODUCTION**| Operations & Production (ಉತ್ಪಾದನೆ ಮತ್ತು ಸಂಸ್ಕರಣೆ) |
| **QC** | Quality Control & Standards (ಗುಣಮಟ್ಟ ನಿಯಂತ್ರಣ) |
| **MARKETING** | Marketing & Distribution (ಮಾರುಕಟ್ಟೆ ಮತ್ತು ವಿತರಣೆ) |
| **TRANSPORT** | Transport & Logistics (ಸಾರಿಗೆ ಮತ್ತು ವಾಹನ ವಿಭಾಗ) |
| **ADMIN** | Administration & HR (ಆಡಳಿತ ಮತ್ತು ಮಾನವ ಸಂಪನ್ಮೂಲ) |
| **IT** | Information Technology (ಮಾಹಿತಿ ತಂತ್ರಜ್ಞಾನ) |

---

## 👥 Demo Test Accounts (Password: `Password@123`)

| Role | Name | Demo Login Email |
| :--- | :--- | :--- |
| **Managing Director (MD / Executive)** | Dr. Suresh (MD) | `ceo@skandasoft.com` |
| **Department Head (Accounts)** | Sunil Verma (Dept Head) | `sunil.verma@skandasoft.com` |
| **Section Assistant (Staff)** | Ravi Kumar (Staff) | `ravi.kumar@skandasoft.com` |
| **System Administrator** | Administrator | `admin@skandasoft.com` |

---

## 🔒 100% On-Premises & Private
- **Zero Cloud Dependence:** Works 100% offline or on office LAN.
- **No Recurring Fees:** No AWS/GCP bills.
- **Full Data Sovereignty:** All files stay on the office computer.
