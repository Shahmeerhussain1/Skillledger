-- =====================================================================
-- SkillLedger  |  06  Skill catalogue + demo accounts
-- Demo password for every demo account:  demo1234
-- =====================================================================
INSERT INTO skill_category (category_id, name) VALUES
 (1,'Backend'),(2,'Frontend'),(3,'Mobile'),(4,'Cloud'),(5,'DevOps'),(6,'Data & Analytics'),(7,'AI & ML'),(8,'Databases'),
 (9,'Security'),(10,'Design & UX'),(11,'Embedded & IoT'),(12,'Game Dev'),(13,'Testing & QA'),(14,'Soft Skills'),(15,'Networking'),(16,'Blockchain');

INSERT INTO skill (name, category_id) VALUES
 ('Node.js',1),('Express',1),('Django',1),('Spring Boot',1),('Flask',1),('FastAPI',1),('Go',1),('Java',1),('Python',1),('C++',1),('Rust',1),
 ('React',2),('Vue',2),('Angular',2),('TypeScript',2),('JavaScript',2),('HTML/CSS',2),('Tailwind CSS',2),('Next.js',2),
 ('Flutter',3),('React Native',3),('Kotlin',3),('Swift',3),('Android',3),('iOS',3),
 ('AWS',4),('Azure',4),('Google Cloud',4),('Terraform',4),('Serverless',4),('Cloud Architecture',4),
 ('Docker',5),('Kubernetes',5),('CI/CD',5),('Jenkins',5),('GitHub Actions',5),('Linux',5),('Ansible',5),('Prometheus',5),
 ('Pandas',6),('Power BI',6),('Tableau',6),('Spark',6),('ETL',6),('Excel',6),('Statistics',6),
 ('Machine Learning',7),('TensorFlow',7),('PyTorch',7),('NLP',7),('Computer Vision',7),('LLMs',7),('Scikit-learn',7),
 ('PostgreSQL',8),('MySQL',8),('MongoDB',8),('Redis',8),('SQL',8),('Database Design',8),('Query Optimization',8),
 ('Cybersecurity',9),('Penetration Testing',9),('Cryptography',9),('OWASP',9),('Network Security',9),
 ('Figma',10),('UI Design',10),('UX Research',10),('Three.js',10),('Animation',10),('Branding',10),
 ('Arduino',11),('Raspberry Pi',11),('Embedded C',11),('IoT',11),('FPGA',11),
 ('Unity',12),('Unreal Engine',12),('Godot',12),('C#',12),('Game Design',12),
 ('Selenium',13),('Jest',13),('Cypress',13),('Test Automation',13),('Postman',13),
 ('Leadership',14),('Communication',14),('Teamwork',14),('Agile',14),('Public Speaking',14),('Project Management',14),
 ('TCP/IP',15),('Cisco',15),('Routing',15),('Wireshark',15),
 ('Solidity',16),('Ethereum',16),('Smart Contracts',16),('Web3',16);

-- every skill name is also a search word (full lower-case name, weight 2)
INSERT INTO skill_alias (alias, category_id, skill_id, weight)
SELECT lower(name), category_id, skill_id, 2 FROM skill;

-- single-word skill names that are written differently in the wild
INSERT INTO skill_alias (alias, category_id, skill_id, weight)
SELECT v.alias, s.category_id, s.skill_id, 2
FROM (VALUES ('js','JavaScript'),('ts','TypeScript'),('node','Node.js'),('nodejs','Node.js'),('postgres','PostgreSQL'),('k8s','Kubernetes'),
             ('py','Python'),('cpp','C++'),('golang','Go'),('reactjs','React'),('vuejs','Vue'),('css','HTML/CSS'),('html','HTML/CSS'),
             ('tailwind','Tailwind CSS'),('nextjs','Next.js'),('gcp','Google Cloud'),('ml','Machine Learning'),('pytorch','PyTorch'),
             ('tensorflow','TensorFlow'),('sklearn','Scikit-learn'),('llm','LLMs'),('ci','CI/CD'),('cd','CI/CD'),('github','GitHub Actions'),
             ('spring','Spring Boot'),('csharp','C#'),('three','Three.js'),('threejs','Three.js'),('pentest','Penetration Testing'),
             ('powerbi','Power BI'),('scrum','Agile'),('unreal','Unreal Engine')) AS v(alias, skill)
JOIN skill s ON s.name = v.skill
ON CONFLICT DO NOTHING;

-- category-level "meaning" words: this is what lets "cloud pipelines" find DevOps people
INSERT INTO skill_alias (alias, category_id, weight)
SELECT w, c, 1 FROM (VALUES
 (1,'backend'),(1,'server'),(1,'servers'),(1,'api'),(1,'apis'),(1,'rest'),(1,'microservices'),(1,'service'),(1,'services'),(1,'scalable'),
 (2,'frontend'),(2,'web'),(2,'website'),(2,'websites'),(2,'ui'),(2,'browser'),(2,'responsive'),(2,'interface'),(2,'interfaces'),(2,'pages'),
 (3,'mobile'),(3,'app'),(3,'apps'),(3,'phone'),(3,'phones'),(3,'tablet'),
 (4,'cloud'),(4,'infrastructure'),(4,'hosting'),(4,'scalability'),(4,'provisioning'),(4,'iac'),
 (5,'devops'),(5,'pipeline'),(5,'pipelines'),(5,'deploy'),(5,'deployment'),(5,'deployments'),(5,'container'),(5,'containers'),(5,'automation'),
 (5,'release'),(5,'releases'),(5,'orchestration'),(5,'sre'),(5,'monitoring'),(5,'observability'),
 (6,'data'),(6,'analytics'),(6,'analysis'),(6,'dashboard'),(6,'dashboards'),(6,'reporting'),(6,'insights'),(6,'visualization'),
 (7,'ai'),(7,'learning'),(7,'neural'),(7,'intelligence'),(7,'model'),(7,'models'),(7,'prediction'),(7,'predictive'),(7,'chatbot'),(7,'deep'),(7,'genai'),
 (8,'database'),(8,'databases'),(8,'query'),(8,'queries'),(8,'storage'),(8,'schema'),(8,'indexing'),(8,'transactions'),(8,'relational'),
 (9,'security'),(9,'secure'),(9,'hacking'),(9,'hacker'),(9,'vulnerabilities'),(9,'vulnerability'),(9,'threat'),(9,'encryption'),(9,'privacy'),(9,'ethical'),
 (10,'design'),(10,'designer'),(10,'ux'),(10,'ui'),(10,'visual'),(10,'creative'),(10,'3d'),(10,'animations'),(10,'prototype'),
 (11,'embedded'),(11,'hardware'),(11,'sensor'),(11,'sensors'),(11,'microcontroller'),(11,'firmware'),(11,'robotics'),(11,'devices'),
 (12,'game'),(12,'games'),(12,'gaming'),(12,'gameplay'),(12,'engine'),(12,'graphics'),(12,'3d'),
 (13,'testing'),(13,'test'),(13,'tests'),(13,'qa'),(13,'quality'),(13,'bugs'),(13,'regression'),(13,'automation'),
 (14,'leadership'),(14,'lead'),(14,'team'),(14,'communication'),(14,'collaboration'),(14,'management'),(14,'mentor'),(14,'presentation'),
 (15,'network'),(15,'networks'),(15,'networking'),(15,'protocol'),(15,'protocols'),(15,'lan'),(15,'wan'),
 (16,'blockchain'),(16,'crypto'),(16,'contract'),(16,'contracts'),(16,'token'),(16,'decentralized'),(16,'ledger')
) AS t(c, w)
ON CONFLICT DO NOTHING;

-- =====================================================================
-- DEMO ACCOUNTS (password for all: demo1234)
-- =====================================================================
INSERT INTO app_user (email, password_hash, full_name, role) VALUES
 ('admin@skillledger.dev',     '{{HASH}}', 'System Admin',     'admin'),
 ('recruiter@skillledger.dev', '{{HASH}}', 'Rina Recruiter',   'recruiter'),
 ('teacher@skillledger.dev',   '{{HASH}}', 'Dr. Ayesha Khan',  'endorser'),
 ('teacher2@skillledger.dev',  '{{HASH}}', 'Prof. Daniel Cho', 'endorser'),
 ('student@skillledger.dev',   '{{HASH}}', 'Alex Rivera',      'student'),
 ('student2@skillledger.dev',  '{{HASH}}', 'Maya Chen',        'student');

INSERT INTO student_profile (user_id, username, headline, bio, university, location, theme, settings)
SELECT user_id, 'alex', 'Full-stack developer who loves databases and 3D on the web',
       'Final-year CS student. I build data-heavy web apps, tune slow SQL queries for fun, and ship side projects every semester.',
       'National Institute of Technology', ROW('Karachi', 'Pakistan')::geo_location, 'cyberpunk',
       '{"portfolio":"neon","cv":"modern","links":{"github":"https://github.com/alex-demo","linkedin":"https://linkedin.com/in/alex-demo","website":"https://alex.example.dev"}}'::jsonb
FROM app_user WHERE email = 'student@skillledger.dev';

INSERT INTO student_profile (user_id, username, headline, bio, university, location, theme, settings)
SELECT user_id, 'maya', 'Machine learning student and open-source contributor',
       'Researching vision models and writing clean Python.', 'National Institute of Technology',
       ROW('Lahore', 'Pakistan')::geo_location, 'aurora', '{"portfolio":"glass","cv":"minimal"}'::jsonb
FROM app_user WHERE email = 'student2@skillledger.dev';

-- Alex's skill claims
INSERT INTO skill_claim (user_id, skill_id, level)
SELECT u.user_id, s.skill_id, v.lvl
FROM (VALUES ('PostgreSQL',5),('Query Optimization',4),('Node.js',4),('React',4),('Python',4),('Docker',3),('Three.js',3),('Kubernetes',2),('TypeScript',4),('Communication',3)) AS v(name, lvl)
JOIN skill s ON s.name = v.name
CROSS JOIN (SELECT user_id FROM app_user WHERE email = 'student@skillledger.dev') u;

INSERT INTO skill_claim (user_id, skill_id, level)
SELECT u.user_id, s.skill_id, v.lvl
FROM (VALUES ('Python',5),('Machine Learning',4),('PyTorch',4),('Computer Vision',3),('Pandas',4)) AS v(name, lvl)
JOIN skill s ON s.name = v.name
CROSS JOIN (SELECT user_id FROM app_user WHERE email = 'student2@skillledger.dev') u;

-- Alex's evidence
INSERT INTO evidence (claim_id, type, title, url)
SELECT c.claim_id, v.t::evidence_type, v.title, v.url
FROM (VALUES
  ('PostgreSQL','certificate','Advanced SQL course certificate','https://example.com/certs/advanced-sql'),
  ('PostgreSQL','project','Indexing benchmark on 1M rows','https://github.com/alex-demo/pg-index-bench'),
  ('Query Optimization','article','Blog: reading EXPLAIN plans','https://alex.example.dev/explain'),
  ('Node.js','github','REST API for a booking system','https://github.com/alex-demo/booking-api'),
  ('React','github','Portfolio UI repository','https://github.com/alex-demo/portfolio-ui'),
  ('React','video','Conference lightning talk','https://example.com/talks/react'),
  ('Python','certificate','Python for Data certificate','https://example.com/certs/python'),
  ('Docker','project','Containerised the booking API','https://github.com/alex-demo/booking-api'),
  ('Three.js','github','3D skill galaxy experiment','https://github.com/alex-demo/galaxy')
) AS v(skill, t, title, url)
JOIN skill s ON s.name = v.skill
JOIN skill_claim c ON c.skill_id = s.skill_id
JOIN app_user u ON u.user_id = c.user_id AND u.email = 'student@skillledger.dev';

-- Endorsements for Alex (teachers + a peer)
INSERT INTO endorsement (claim_id, endorser_id, comment)
SELECT c.claim_id, e.user_id, v.comment
FROM (VALUES
  ('PostgreSQL','teacher@skillledger.dev','Best database project in my Advanced DBMS class.'),
  ('PostgreSQL','teacher2@skillledger.dev','Understands indexing and transactions beyond the syllabus.'),
  ('PostgreSQL','student2@skillledger.dev','Helped me debug a slow query in minutes.'),
  ('Query Optimization','teacher@skillledger.dev','Explains execution plans clearly.'),
  ('Node.js','teacher2@skillledger.dev','Clean, well-tested API code.'),
  ('React','student2@skillledger.dev','Great component design.')
) AS v(skill, endorser, comment)
JOIN skill s ON s.name = v.skill
JOIN skill_claim c ON c.skill_id = s.skill_id
JOIN app_user u ON u.user_id = c.user_id AND u.email = 'student@skillledger.dev'
JOIN app_user e ON e.email = v.endorser;

-- Maya's evidence
INSERT INTO evidence (claim_id, type, title, url)
SELECT c.claim_id, v.t::evidence_type, v.title, v.url
FROM (VALUES ('Machine Learning','github','Image classifier repo','https://github.com/maya-demo/vision'),
             ('PyTorch','certificate','Deep learning specialization','https://example.com/certs/dl'),
             ('Python','project','Open-source data tools','https://github.com/maya-demo/tools')) AS v(skill, t, title, url)
JOIN skill s ON s.name = v.skill
JOIN skill_claim c ON c.skill_id = s.skill_id
JOIN app_user u ON u.user_id = c.user_id AND u.email = 'student2@skillledger.dev';

-- Projects and education/experience
INSERT INTO project (user_id, title, description, url, tech)
SELECT u.user_id, v.title, v.descr, v.url, v.tech
FROM (VALUES
  ('SkillLedger','A verified student profile platform with AI search and time travel, built on PostgreSQL.','https://github.com/alex-demo/skillledger', ARRAY['PostgreSQL','Node.js','React','Three.js']),
  ('Booking API','Seat reservation service that uses row locks to prevent double bookings.','https://github.com/alex-demo/booking-api', ARRAY['Node.js','PostgreSQL','Docker']),
  ('Galaxy','A 3D visualisation of a developer''s skills.','https://github.com/alex-demo/galaxy', ARRAY['Three.js','React'])
) AS v(title, descr, url, tech)
CROSS JOIN (SELECT user_id FROM app_user WHERE email = 'student@skillledger.dev') u;

INSERT INTO profile_item (user_id, kind, title, organization, start_date, end_date, details)
SELECT u.user_id, v.kind::item_kind, v.title, v.org, v.s::date, v.e::date, v.d
FROM (VALUES
  ('education','BS Computer Science','National Institute of Technology','2022-09-01',NULL,'Focus on databases and distributed systems.'),
  ('experience','Backend Intern','Northwind Labs','2025-06-01','2025-09-01','Cut report query time from 4s to 200ms by adding the right indexes.'),
  ('experience','Teaching Assistant, Databases','National Institute of Technology','2025-01-01','2025-05-30','Ran weekly SQL labs for 60 students.')
) AS v(kind, title, org, s, e, d)
CROSS JOIN (SELECT user_id FROM app_user WHERE email = 'student@skillledger.dev') u;

INSERT INTO profile_item (user_id, kind, title, organization, start_date, details)
SELECT user_id, 'education', 'BS Computer Science', 'National Institute of Technology', '2022-09-01', 'Research assistant in the vision lab.'
FROM app_user WHERE email = 'student2@skillledger.dev';
