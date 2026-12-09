-- عندك — Andek · 0004 · Seed: categories + launch coupons
insert into public.categories(id, name_ar, name_en, name_fr, sort_order) values
 ('grocery','بقالة','Grocery','Épicerie',1),
 ('bakery','مخبزة وحلويات','Bakery & Sweets','Boulangerie',2),
 ('pharmacy','صيدلية','Pharmacy','Pharmacie',3),
 ('butcher','لحوم ودواجن','Butcher','Boucherie',4),
 ('produce','خضر وفواكه','Fruits & Vegetables','Fruits et légumes',5),
 ('restaurant','مطاعم','Restaurants','Restaurants',6),
 ('cafe','مقاهي ومشروبات','Cafés & Drinks','Cafés et boissons',7),
 ('electronics','إلكترونيات','Electronics','Électronique',8),
 ('household','أدوات منزلية','Household','Maison',9),
 ('other','أخرى','Other','Autre',10)
on conflict (id) do nothing;

insert into public.coupons(code, kind, value, min_subtotal_dzd, per_user_limit) values
 ('ANDEK10','percent',10,500,1),
 ('TAWSSIL','free_delivery',0,300,1)
on conflict (code) do nothing;
