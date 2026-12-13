# Image Uploads

Signed-in editors can upload still JPEG, PNG, or WebP images up to 3 MiB and 16 million pixels. The server decodes each image and stores it as an immutable WebP. Its URL is public as soon as the upload completes. PostgreSQL records the ID, URL, dimensions, and encoded size. [Local Image Storage](local-development.md)
