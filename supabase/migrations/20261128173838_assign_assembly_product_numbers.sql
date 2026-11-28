alter table public.assemblies
  add column product_number text,
  add constraint assemblies_product_number_format check (product_number ~ '^[0-9]{2,3}-[0-9]{3}$'),
  add constraint assemblies_product_number_unique unique (product_number);

-- Use stable assembly IDs so renames and category changes preserve the assignment.
update public.assemblies as assembly
set product_number = assignment.product_number,
    category = assignment.category
from (values
  ('315f8c00-8098-4f56-bf60-942e0b622cf3', '10-001', 'Base Cabinets'),
  ('92a718cd-47ca-4a32-a170-73a376d5dcd8', '910-001', 'Sphero'),
  ('3bcdbcf1-4ec7-4f15-8412-c1bbb0f8d41d', '910-002', 'Sphero'),
  ('4a5e41d5-a7d2-4c09-aee8-b996bffb30af', '11-001', 'Base Cabinets'),
  ('0847f272-0077-495e-9787-2323b55e6334', '11-002', 'Base Cabinets'),
  ('654ac46b-6146-4f63-9dfa-36a970b61f81', '12-001', 'Base Cabinets'),
  ('b0721d9e-6dfd-4256-9b64-ab7332b350bc', '12-002', 'Base Cabinets'),
  ('96525523-8dc6-467c-9be8-9684ce8e6603', '12-003', 'Base Cabinets'),
  ('4875c283-b459-4d93-9f97-bae4ea896341', '13-001', 'Base Cabinets'),
  ('39b41994-bad6-4882-9fc1-5b4c762b7909', '13-002', 'Base Cabinets'),
  ('5de90fbf-556d-49bd-98b4-4fa92a83fecb', '13-003', 'Base Cabinets'),
  ('8aefca2b-0318-4957-8d08-f8f41ed0b52a', '14-001', 'Base Cabinets'),
  ('99f5340c-071f-420d-b5ad-bf2ebedea1e4', '14-002', 'Base Cabinets'),
  ('669fdb7a-1714-4899-b671-8aff73133cbb', '15-001', 'Base Cabinets'),
  ('ebc9325e-c4ee-4324-bcb5-9822425b5653', '15-002', 'Base Cabinets'),
  ('80ab9908-fa03-4c4b-b410-5137b589ddf2', '15-003', 'Base Cabinets'),
  ('62238f78-64fe-42d8-a4f5-4f74a9bb601a', '15-004', 'Base Cabinets'),
  ('03e6a29a-81a2-45fe-b372-9c616c9f2ae0', '15-005', 'Base Cabinets'),
  ('9a2ee335-31f6-4a6e-9992-9e10bcbac9d0', '900-006', 'Hoover Systems'),
  ('d10186a0-b080-49ac-b56a-38adf53e5830', '21-001', 'Wall Cabinets'),
  ('c7262ded-cbd5-4124-9880-751b9bb58330', '21-002', 'Wall Cabinets'),
  ('98c29efa-c190-4da8-b44d-d677215a54d4', '24-001', 'Wall Cabinets'),
  ('9db27fcf-c9eb-4810-aee1-bc58934707b2', '24-002', 'Wall Cabinets'),
  ('19d2f2fc-1266-4ca0-a470-eaae9642b884', '24-003', 'Wall Cabinets'),
  ('bed6447a-3000-4c63-9d4f-793e0c7073c5', '31-001', 'Tall Cabinets'),
  ('08774880-779d-4cd0-a40f-5c62c2e7e0fa', '31-002', 'Tall Cabinets'),
  ('13cae28b-fe66-4cd4-92dc-88ad3d6bd080', '41-001', 'Countertops'),
  ('46c2604b-09b6-4cb7-9156-8d44158b493f', '41-002', 'Countertops'),
  ('188c4ee5-073d-4b98-b870-50e530550587', '41-003', 'Countertops'),
  ('6d4f2e9e-915f-4650-b8d1-7df97ac246be', '41-004', 'Countertops'),
  ('73f6fbbb-7a92-45e4-8b18-ad3b6463a005', '42-001', 'Countertops'),
  ('78b53105-43f4-4f82-bfe9-bd3ca9075f8a', '42-002', 'Countertops'),
  ('e213080f-58d6-4388-a1fc-faa94e1065d7', '42-003', 'Countertops'),
  ('f2963a55-2421-42f5-a4f1-8f32cbb75745', '42-004', 'Countertops'),
  ('43758e55-a6b6-4da0-8776-49247ff6a3bf', '43-001', 'Countertops'),
  ('d19ee1a8-a899-43ca-8091-aa7ddda40852', '43-002', 'Countertops'),
  ('b02aef65-fcae-4a9f-8f95-afbda78618d1', '900-007', 'Hoover Systems'),
  ('85aacf8f-5034-4991-8e38-805b652da599', '900-008', 'Hoover Systems'),
  ('0e7a233d-a3f0-4f28-b48a-91321fcaeff7', '900-009', 'Hoover Systems'),
  ('40286e33-6afe-4b61-8ebb-eabffa681641', '900-010', 'Hoover Systems'),
  ('dad26b3e-c9f0-4688-b818-2aa7b1405994', '900-011', 'Hoover Systems'),
  ('04862c53-4c4f-40e9-a6ad-78b61eeea076', '900-012', 'Hoover Systems'),
  ('84f08acf-b8e6-4420-9777-7169b0d66d73', '51-001', 'Panels and Finished Ends'),
  ('aca23c81-d202-4d88-a021-737d31ddd495', '51-002', 'Panels and Finished Ends'),
  ('b277d28a-b8df-42b3-82da-eab5cf1c9dfe', '51-003', 'Panels and Finished Ends'),
  ('bf069238-ce3f-40b2-b5b5-cb7f363001e6', '51-004', 'Panels and Finished Ends'),
  ('407fbcc6-4485-49f0-9b97-9e6c3d0d0130', '51-005', 'Panels and Finished Ends'),
  ('9190147e-a8ff-4079-856b-242f4ddc70ba', '900-001', 'Hoover Systems'),
  ('c9edf199-1bec-4cb1-a10f-dd47336ea379', '900-002', 'Hoover Systems'),
  ('e8c73ab1-f268-4c4a-ae6e-41c08f33ebda', '900-003', 'Hoover Systems'),
  ('750ffe4c-52ac-47de-a86a-abd7198ea5d1', '61-001', 'Hardware and Accessories'),
  ('ee593ce1-882d-4d8f-ad4d-6ebb983d54d8', '61-002', 'Hardware and Accessories'),
  ('815dc79c-f404-4c2c-b581-daf27718397a', '62-001', 'Hardware and Accessories'),
  ('d3ef5c7e-4321-40d7-ad77-bbe815d92443', '900-004', 'Hoover Systems'),
  ('9408f8f7-4f58-41c7-926b-f97377401a05', '900-005', 'Hoover Systems'),
  ('899dd590-7806-47b5-97ae-d440abe67627', '71-003', 'Custom Millwork'),
  ('5bdbb04d-cbbb-41fc-b185-9606bd927f6c', '72-001', 'Custom Millwork'),
  ('e1705c9a-877a-4ee2-beb0-6bac70c27a88', '72-002', 'Custom Millwork'),
  ('75a9af22-5390-4e0e-b0d5-ea6d485ba373', '73-001', 'Custom Millwork'),
  ('13111407-3229-400c-a0e3-0d7ed6e712e6', '73-002', 'Custom Millwork'),
  ('7122397c-aa49-44f7-bfe2-1068c75ec2b0', '79-001', 'Custom Millwork')
) as assignment(id, product_number, category)
where assembly.id = assignment.id::uuid
  and assembly.active
  and assembly.product_number is null;

-- Retain the new categories even if they later have no active assemblies.
insert into public.assembly_categories (name)
select distinct category
from public.assemblies
where product_number is not null
on conflict do nothing;
